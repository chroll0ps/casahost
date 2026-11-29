'use client';

import React, { useState, useEffect, useRef, Suspense, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  ShieldCheck,
  Zap,
  Wifi,
  Lock,
  Smartphone,
  Headphones,
  Mail,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  RefreshCw,
  XCircle
} from 'lucide-react';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch, ApiError, extractApiData } from '@/lib/api/client';
import { mapBackendUser } from '@/lib/repositories/api/ApiUserRepository';
import { formatQrTime, qrTimelineMarker, remainingQrSeconds } from '@/lib/auth/qr-helpers';
import { canReuseOwnerChallenge, canReuseOwnerChallengeRequest } from '@/lib/auth/challenge-lifecycle';
import { readLastOwnerRoute, safeOwnerReturnPath, OWNER_AUTHENTICATED_LANDING } from '@/lib/auth/route-guard';
import { CasahostLoadingScreen } from '@/components/owner/CasahostLoadingScreen';
import { useCurrentUser } from '@/hooks/useAuth';

function mapQrInitializationError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Too many sign-in requests. Please wait a moment and try again.';
    if (error.status === 503 || error.status === 504) return 'Temporary sign-in is unavailable right now. Please try again shortly.';
    if (error.status === 0) return 'Unable to reach CASAHOST. Check your connection and try again.';
    if (error.status === 400 || error.status === 422) return 'This sign-in request could not be started. Please try again.';
  }
  return 'Unable to start secure sign-in. Please try again.';
}

function traceTemporaryCodeBrowser(phase: string, details: Record<string, unknown>): void {
  if (process.env.NODE_ENV !== 'development') return;
  // Development breakpoint only: never include the raw code, browser
  // authority, cookies, or any credential material in the browser console.
  console.info('[TEMP_CODE_TRACE_WEB]', phase, details);
}

type OwnerChallengeData = {
  challengeId: string;
  qrPayload: string;
  browserToken: string;
  expiresAt: string;
};

type ChallengeResponse = OwnerChallengeData | { data: OwnerChallengeData };

function safeBrowserBindingFingerprint(value: string): string {
  // A short non-secret development fingerprint is useful for proving that
  // INIT and VERIFY used the same browser authority without exposing it.
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${(hash >>> 0).toString(16).padStart(8, '0')}:${value.length}`;
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    data: authenticatedUser,
    error: authBootstrapError,
    isLoading: authBootstrapLoading,
  } = useCurrentUser();
  // A cached user is not proof of authentication when the latest canonical
  // `/api/auth/me` request failed (for example after WebSession revocation).
  // Treat that state as signed out so `/login` cannot bounce back to a stale
  // dashboard in a redirect loop.
  const canRenderLogin = !authBootstrapLoading && (!authenticatedUser || !!authBootstrapError);
  const requestedReturnPath = safeOwnerReturnPath(searchParams?.get('next'));

  React.useEffect(() => {
    if (authenticatedUser && !authBootstrapError) {
      router.replace(readLastOwnerRoute() ?? OWNER_AUTHENTICATED_LANDING);
    }
  }, [authenticatedUser, authBootstrapError, router]);

  // Portal Gate State
  const [isVerifyingGate, setIsVerifyingGate] = useState<boolean>(true);
  const [isGateValid, setIsGateValid] = useState<boolean>(false);
  const [gateMessage, setGateMessage] = useState<string>('');
  const [ownerName, setOwnerName] = useState<string>('');

  // QR Timer countdown
  // Until the server returns an expiry, no countdown value is known. Keep
  // the loading state visibly indeterminate instead of presenting a fake
  // two-minute window.
  const [timeLeft, setTimeLeft] = useState<number>(0);

  // Real QR Challenge State
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [qrStatus, setQrStatus] = useState<'IDLE' | 'PENDING' | 'SCANNED' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'ERROR'>('IDLE');
  const [qrError, setQrError] = useState<string>('');
  const [isQrLoading, setIsQrLoading] = useState<boolean>(false);
  const [qrTotalDuration, setQrTotalDuration] = useState<number>(120);
  const [loginMode, setLoginMode] = useState<'QR' | 'TEMPORARY_CODE'>('QR');
  const [temporaryCode, setTemporaryCode] = useState('');
  const [temporaryCodeError, setTemporaryCodeError] = useState('');
  const [temporaryCodeLoading, setTemporaryCodeLoading] = useState(false);
  const [temporaryCodeEnabled, setTemporaryCodeEnabled] = useState(false);

  const login = useAuthStore((state) => state.login);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const consumingQrRef = useRef(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const qrGenerationRef = useRef(0);
  const challengeRef = useRef<{ challengeId: string; browserToken: string } | null>(null);
  // React Strict Mode may replay an effect during development. Reuse the
  // same server initialization promise for the same mode so that an effect
  // replay cannot silently create Challenge B while Challenge A is pending.
  const challengeInitRef = useRef<{
    mode: 'QR' | 'TEMPORARY_CODE';
    request: Promise<ChallengeResponse>;
    data?: OwnerChallengeData;
  } | null>(null);

  const cleanupQr = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    consumingQrRef.current = false;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const initQrChallenge = useCallback(async (forceNew = false) => {
    const generation = ++qrGenerationRef.current;

    const existingLifecycle = challengeInitRef.current;
    const existingData = existingLifecycle?.mode === loginMode ? existingLifecycle.data : undefined;
    const existingDataUsable = canReuseOwnerChallenge(
      existingData ? { ...existingData, mode: loginMode } : null,
      loginMode,
    );
    // A request that is still pending has no response data yet, but it is
    // already the active login transaction. Reuse that promise during Strict
    // Mode/effect replay instead of clearing it and creating Challenge B.
    const existingRequestInFlight = canReuseOwnerChallengeRequest(existingLifecycle, loginMode);

    // An active challenge is the login transaction. Re-rendering, StrictMode
    // effect replay, polling, pairing, and code generation must all continue
    // using it rather than opening a second transaction on the server.
    if (!forceNew && (existingDataUsable || existingRequestInFlight)) {
      cleanupQr();
    } else {
      cleanupQr();
      challengeInitRef.current = null;
      challengeRef.current = null;
      setTemporaryCode('');
      setTemporaryCodeError('');
    }

    setIsQrLoading(true);
    setQrError('');
    setQrStatus('PENDING');
    setQrCodeDataUrl('');
    setTimeLeft(0);
    setQrTotalDuration(0);

    try {
      const existingRequest = !forceNew && challengeInitRef.current?.mode === loginMode
        ? challengeInitRef.current.request
        : null;
      const request = existingRequest ?? apiFetch<ChallengeResponse>('/api/auth/owner/challenges', {
        method: 'POST',
        body: loginMode === 'TEMPORARY_CODE' ? JSON.stringify({ mode: 'TEMPORARY_CODE' }) : undefined,
      });
      if (!existingRequest) {
        challengeInitRef.current = { mode: loginMode, request };
      }
      const rawChallengeData = existingDataUsable && existingData
        ? existingData
        : await request;
      // Auth responses are normally unwrapped, but tolerate the shared
      // response envelope so a deployment proxy cannot turn a valid pairing
      // request into an empty QR state.
      const challengeData = extractApiData<OwnerChallengeData>(rawChallengeData);

      if (!challengeData || !challengeData.challengeId || !challengeData.qrPayload || !challengeData.browserToken || !challengeData.expiresAt) {
        throw new Error('Failed to generate secure QR challenge.');
      }
      if (generation !== qrGenerationRef.current) return;
      if (challengeInitRef.current?.mode === loginMode) {
        challengeInitRef.current.data = challengeData;
      }
      // Only the active lifecycle generation may become the challenge used by
      // verification. A request from a previous mode can resolve after the
      // user has switched tabs; keeping that stale reference would submit a
      // valid code against the wrong challenge without changing the visible
      // QR state.
      challengeRef.current = { challengeId: challengeData.challengeId, browserToken: challengeData.browserToken };
      traceTemporaryCodeBrowser('CHALLENGE_READY', {
        challengeId: challengeData.challengeId,
        mode: loginMode,
        browserAuthorityPresent: Boolean(challengeData.browserToken),
        browserBindingFingerprint: safeBrowserBindingFingerprint(challengeData.browserToken),
        expiresAt: challengeData.expiresAt,
      });

      const expiryMs = Date.parse(challengeData.expiresAt);
      if (!Number.isFinite(expiryMs)) throw new Error('Secure QR expiry is unavailable.');

      const totalSecs = Math.max(1, remainingQrSeconds(challengeData.expiresAt));
      setTimeLeft(totalSecs);
      setQrTotalDuration(totalSecs);

      // Generate data URL for QR Code
      const dataUrl = await QRCode.toDataURL(challengeData.qrPayload, {
        width: 160,
        margin: 1,
        color: {
          dark: '#111827',
          light: '#FFFFFF',
        },
      });
      if (generation !== qrGenerationRef.current) return;
      setQrCodeDataUrl(dataUrl);
      setIsQrLoading(false);

      const stopTimers = () => {
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      };

      const applyStatus = async (status: string) => {
        if (generation !== qrGenerationRef.current) return;
        if (status === 'SCANNED') {
          setQrStatus('SCANNED');
        } else if (status === 'APPROVED') {
          setQrStatus('APPROVED');
          stopTimers();
          if (consumingQrRef.current) return;
          consumingQrRef.current = true;
          try {
            await apiFetch<{ status: string; user?: { id: number | string; email: string; firstName?: string; lastName?: string; role?: string; photoUrl?: string } }>(
              `/api/auth/owner/challenges/${encodeURIComponent(challengeData.challengeId)}/consume`,
              { method: 'POST', headers: { 'X-Casahost-Browser-Token': challengeData.browserToken } },
            );
            if (generation !== qrGenerationRef.current) return;
            const sessionBody = await apiFetch<Record<string, unknown>>('/api/auth/me');
            if (generation !== qrGenerationRef.current) return;
            traceTemporaryCodeBrowser('SESSION_BOOTSTRAP_ACCEPTED', {
              challengeId: challengeData.challengeId,
              browserBindingFingerprint: safeBrowserBindingFingerprint(challengeData.browserToken),
              httpStatus: 200,
            });
            const authenticatedUser = mapBackendUser(extractApiData<{ id: number | string; email: string; firstName?: string; lastName?: string; role?: string; photoUrl?: string; tenants?: Array<{ id?: string; name?: string; role?: string; status?: string }> }>(sessionBody));
            setQrError('');
            setTemporaryCodeError('');
            login({ user: authenticatedUser });
            router.replace(requestedReturnPath ?? OWNER_AUTHENTICATED_LANDING);
          } catch (consumeErr) {
            if (generation !== qrGenerationRef.current) return;
            consumingQrRef.current = false;
            setQrError(consumeErr instanceof Error ? consumeErr.message : 'Failed to finalize session after QR approval.');
            setQrStatus('ERROR');
          }
        } else if (status === 'REJECTED') {
          setQrStatus('REJECTED');
          setQrError('Login request was declined from your mobile device.');
          stopTimers();
        } else if (status === 'EXPIRED') {
          setQrStatus('EXPIRED');
          setTimeLeft(0);
          stopTimers();
        }
      };

      // Derive each tick from the server-issued expiry rather than decrementing
      // a local counter, which prevents drift and negative values.
      timerRef.current = setInterval(() => {
        if (generation !== qrGenerationRef.current) return;
        const remaining = remainingQrSeconds(challengeData.expiresAt);
        setTimeLeft(remaining);
        if (remaining <= 0) {
          stopTimers();
          // One final server read makes the terminal state authoritative and
          // atomically expires PENDING/SCANNED challenges on the backend.
          void apiFetch<{ status: string }>(
            `/api/auth/owner/challenges/${encodeURIComponent(challengeData.challengeId)}/status`,
            { headers: { 'X-Casahost-Browser-Token': challengeData.browserToken } },
          ).then((body) => {
            if (generation !== qrGenerationRef.current) return;
            // A still-pending read after the server-issued expiry is not a
            // usable login state. Keep terminal UI safe at 00:00 while
            // preserving any authoritative APPROVED/CONSUMED/REJECTED state.
            const statusBody = extractApiData<{ status: string }>(body);
            if (statusBody.status === 'PENDING' || statusBody.status === 'SCANNED') {
              setQrStatus('EXPIRED');
              setTimeLeft(0);
              return;
            }
            void applyStatus(statusBody.status);
          }).catch(() => {
            if (generation === qrGenerationRef.current) {
              setQrStatus('EXPIRED');
            }
          });
        }
      }, 1000);

      // Poll with the browser-only authority. Native EventSource cannot send
      // a custom header, so do not put this secret into a URL/query string.
      pollRef.current = setInterval(async () => {
        if (generation !== qrGenerationRef.current) return;
        try {
          const statusBody = await apiFetch<{ status: string }>(
            `/api/auth/owner/challenges/${encodeURIComponent(challengeData.challengeId)}/status`,
            { headers: { 'X-Casahost-Browser-Token': challengeData.browserToken } },
          );
          const status = extractApiData<{ status: string }>(statusBody).status;

          await applyStatus(status);
        } catch {
          // Keep polling on transient transport failures; no auth state is
          // created until the server confirms the cookie session.
        }
      }, 1500);
    } catch (err) {
      // A refresh may have started a newer challenge while this request was
      // still in flight. Do not let the stale response overwrite the active
      // challenge's state or surface a misleading error.
      if (generation !== qrGenerationRef.current) return;
      setIsQrLoading(false);
      setQrStatus('ERROR');
      setQrError(mapQrInitializationError(err));
      if (challengeInitRef.current?.mode === loginMode && !challengeInitRef.current.data) {
        challengeInitRef.current = null;
      }
    }
  }, [cleanupQr, login, loginMode, requestedReturnPath, router]);

  useEffect(() => {
    if (!canRenderLogin) return;
    let active = true;
    void apiFetch<{ temporaryCodeEnabled: boolean }>('/api/auth/owner/web-login/capabilities')
      .then((value) => {
        if (active) {
          const capabilities = extractApiData<{ temporaryCodeEnabled?: boolean }>(value);
          setTemporaryCodeEnabled(Boolean(capabilities?.temporaryCodeEnabled));
        }
      })
      .catch(() => { if (active) setTemporaryCodeEnabled(false); });
    return () => { active = false; };
  }, [canRenderLogin]);

  const verifyTemporaryCode = useCallback(async () => {
    // Keep the credential a string end-to-end.  Clipboard/autofill may add
    // spaces or hyphens; normalize only those presentation separators and
    // never coerce through Number (which would drop leading zeroes).
    const normalizedCode = temporaryCode.replace(/[\s-]/g, '');
    if (!/^[0-9]{8}$/.test(normalizedCode) || !qrCodeDataUrl) {
      setTemporaryCodeError('Enter the 8-digit code shown on your mobile device.');
      return;
    }
    setTemporaryCodeLoading(true);
    setTemporaryCodeError('');
    const challenge = challengeRef.current;
    if (!challenge) {
      setTemporaryCodeError('Start a new sign-in request and try again.');
      setTemporaryCodeLoading(false);
      return;
    }
    if (process.env.NODE_ENV === 'development' && challengeInitRef.current?.data?.challengeId !== challenge.challengeId) {
      traceTemporaryCodeBrowser('VERIFY_CHALLENGE_MISMATCH', {
        challengeId: challenge.challengeId,
        initializedChallengeId: challengeInitRef.current?.data?.challengeId ?? null,
      });
      setTemporaryCodeError('Start a new sign-in request and try again.');
      setTemporaryCodeLoading(false);
      return;
    }
    traceTemporaryCodeBrowser('VERIFY_REQUEST', {
      challengeId: challenge.challengeId,
      initializedChallengeId: challengeInitRef.current?.data?.challengeId ?? null,
      browserBindingFingerprint: safeBrowserBindingFingerprint(challenge.browserToken),
      codeType: typeof normalizedCode,
      codeLength: normalizedCode.length,
      asciiDigits: /^[0-9]{8}$/.test(normalizedCode),
      browserAuthorityPresent: Boolean(challenge.browserToken),
    });
    try {
      // Keep verification errors separate from the follow-up session bootstrap.
      // A successful code can still be followed by a transient /me or cookie
      // problem; that must never be presented as a wrong code to the Owner.
      try {
        await apiFetch<{ status: string }>(
          `/api/auth/owner/challenges/${encodeURIComponent(challenge.challengeId)}/temporary-code/verify`,
          {
            method: 'POST',
            headers: { 'X-Casahost-Browser-Token': challenge.browserToken },
            body: JSON.stringify({ code: normalizedCode }),
          },
        );
        traceTemporaryCodeBrowser('VERIFY_RESPONSE_ACCEPTED', {
          challengeId: challenge.challengeId,
          browserBindingFingerprint: safeBrowserBindingFingerprint(challenge.browserToken),
        });
        // Verification has succeeded; clear any stale challenge copy before
        // the separate session bootstrap request begins.
        setTemporaryCodeError('');
        setQrError('');
      } catch (error) {
        const candidate = error as { status?: number; statusCode?: number; details?: unknown } | null;
        const status = candidate?.status ?? candidate?.statusCode;
        const details = candidate?.details && typeof candidate.details === 'object' ? candidate.details as { code?: unknown } : undefined;
        const errorCode = typeof details?.code === 'string' ? details.code : undefined;
        if (errorCode === 'CODE_EXPIRED' || status === 410) {
          setTemporaryCodeError('This sign-in code has expired. Start a new request.');
        } else if (errorCode === 'CODE_NOT_AVAILABLE' || errorCode === 'CHALLENGE_NOT_FOUND' || status === 404 || status === 409) {
          setTemporaryCodeError('This sign-in request is no longer available. Start a new request.');
        } else if (status === 429) {
          setTemporaryCodeError('Too many attempts. Please wait a moment.');
        } else if (status === 401) {
          setTemporaryCodeError('That sign-in code is not correct.');
        } else {
          setTemporaryCodeError('Unable to complete sign-in right now. Please try again.');
        }
        return;
      }

      try {
        const sessionBody = await apiFetch<Record<string, unknown>>('/api/auth/me');
        traceTemporaryCodeBrowser('SESSION_BOOTSTRAP_ACCEPTED', {
          challengeId: challenge.challengeId,
          browserBindingFingerprint: safeBrowserBindingFingerprint(challenge.browserToken),
          httpStatus: 200,
        });
        const authenticatedUser = mapBackendUser(extractApiData<{ id: number | string; email: string; firstName?: string; lastName?: string; role?: string; photoUrl?: string; tenants?: Array<{ id?: string; name?: string; role?: string; status?: string }> }>(sessionBody));
        setTemporaryCodeError('');
        setQrError('');
        login({ user: authenticatedUser });
        router.replace(requestedReturnPath ?? OWNER_AUTHENTICATED_LANDING);
      } catch {
        traceTemporaryCodeBrowser('SESSION_BOOTSTRAP_FAILED', {
          challengeId: challenge.challengeId,
          browserBindingFingerprint: safeBrowserBindingFingerprint(challenge.browserToken),
        });
        setTemporaryCodeError('Sign-in was accepted, but the session could not be opened. Please try again.');
      }
    } finally {
      setTemporaryCodeLoading(false);
    }
  }, [login, requestedReturnPath, router, temporaryCode, qrCodeDataUrl]);

  // Manage QR challenge lifecycle
  useEffect(() => {
    if (!canRenderLogin) return;
    initQrChallenge();
    return () => {
      // Invalidate callbacks from an unmounted/previous mode instance. The
      // in-flight initialization promise itself is safely shared above, but
      // its stale continuation must never write state into a dead screen.
      qrGenerationRef.current += 1;
      cleanupQr();
    };
  }, [canRenderLogin, initQrChallenge, cleanupQr]);

  const consumeInvitation = useCallback(async (invitationRef: string) => {
    setIsVerifyingGate(true);
    try {
      const data = await apiFetch<{ userId?: number | string; ownerFirstName?: string }>(`/api/auth/owner/portal-gate/invite/consume?invitationReference=${encodeURIComponent(invitationRef)}`, { method: 'POST' });
      if (data) {
        setIsGateValid(true);
        setGateMessage('');
        if (data.ownerFirstName) setOwnerName(data.ownerFirstName);
        router.replace('/login');
      }
    } catch {
      setIsGateValid(false);
      setGateMessage('Sign-in context unavailable. Use an Admin-generated invitation link.');
    } finally {
      setIsVerifyingGate(false);
    }
  }, [router]);

  const checkGateStatus = useCallback(async () => {
    setIsVerifyingGate(true);
    setGateMessage('');
    try {
      const data = await apiFetch<{ valid: boolean; userId?: number | string; ownerFirstName?: string; ownerLastName?: string }>('/api/auth/owner/portal-gate/status');
      if (data.valid) {
        setIsGateValid(true);
        setGateMessage('');
        if (data.ownerFirstName) setOwnerName(`${data.ownerFirstName} ${data.ownerLastName || ''}`.trim());
      } else {
        setIsGateValid(false);
        setGateMessage('');
      }
    } catch {
      setIsGateValid(false);
      setGateMessage('Secure sign-in context could not be verified. QR authentication remains available.');
    } finally {
      setIsVerifyingGate(false);
    }
  }, []);

  // Check Portal Gate on initial mount & handle URL invitation consume
  useEffect(() => {
    if (!canRenderLogin) return;
    const inviteFromUrl = searchParams ? searchParams.get('invitationReference') || searchParams.get('invite') || searchParams.get('portalReference') : null;

    if (inviteFromUrl) {
      // Consume one-time invitation reference -> sets HttpOnly gate cookie & redirects to clean /login
      consumeInvitation(inviteFromUrl);
    } else {
      // Check for active Portal Gate cookie
      checkGateStatus();
    }
  }, [canRenderLogin, searchParams, consumeInvitation, checkGateStatus]);

  const steps = loginMode === 'TEMPORARY_CODE'
    ? [
      { title: 'Waiting for Mobile', description: 'Open the CASAHOST Mobile app and scan this request', status: 'active' },
      { title: 'Mobile connected', description: 'Generate your one-time sign-in code on mobile', status: 'waiting' },
      { title: 'Code ready', description: 'Enter the code below to continue', status: 'waiting' },
      { title: 'Expired', description: 'Refresh this request to try again', status: 'waiting' },
    ]
    : [
      { title: 'Waiting for scan', description: 'Open the Casahost mobile app and scan QR', status: 'active' },
      { title: 'Scanned', description: 'Waiting for trusted device approval', status: 'waiting' },
      { title: 'Approved', description: 'Establishing secure browser session', status: 'waiting' },
      { title: 'Expired', description: 'Refresh code to attempt again', status: 'waiting' },
    ];

  if (!canRenderLogin) return <CasahostLoadingScreen fullViewport />;

  return (
    <div className="mx-auto grid h-full max-w-7xl grid-cols-1 gap-6 lg:grid-cols-12">
      {/* LEFT PANEL: LUXURY HERO CARD */}
      <div className="relative flex flex-col justify-between overflow-hidden rounded-[28px] p-8 shadow-sm lg:col-span-6 min-h-[580px] bg-slate-900">
        <div
          className="absolute inset-0 bg-cover bg-center transition-transform duration-700 hover:scale-105"
          style={{ backgroundImage: `url('/images/villa-hero.png')` }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/60" />

        <div className="relative z-10 max-w-md pt-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md mb-4">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span>Casahost Luxury Owner Platform</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl leading-tight drop-shadow-sm">
            Your Home.<br />
            Smarter, Safer, Effortless.
          </h1>
          <p className="mt-3.5 text-sm leading-relaxed text-gray-200/90 font-normal">
            Enterprise-grade smart property management designed exclusively for CASAHOST Owners.
          </p>
        </div>

        <div className="relative z-10 rounded-2xl border border-white/20 bg-white/15 p-4.5 backdrop-blur-md shadow-lg">
          <div className="grid grid-cols-4 gap-2 text-center text-white">
            <div className="flex flex-col items-center">
              <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
                <ShieldCheck className="h-4.5 w-4.5" />
              </div>
              <span className="text-xs font-semibold leading-tight">Admin Provisioned</span>
              <span className="mt-0.5 text-[10px] text-gray-300 font-normal">Strict security</span>
            </div>
            <div className="flex flex-col items-center border-l border-white/15">
              <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
                <Zap className="h-4.5 w-4.5" />
              </div>
              <span className="text-xs font-semibold leading-tight">Passwordless</span>
              <span className="mt-0.5 text-[10px] text-gray-300 font-normal">Mobile QR approval</span>
            </div>
            <div className="flex flex-col items-center border-l border-white/15">
              <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
                <Wifi className="h-4.5 w-4.5" />
              </div>
              <span className="text-xs font-semibold leading-tight">Live Telemetry</span>
              <span className="mt-0.5 text-[10px] text-gray-300 font-normal">24/7 control</span>
            </div>
            <div className="flex flex-col items-center border-l border-white/15">
              <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
                <Lock className="h-4.5 w-4.5" />
              </div>
              <span className="text-xs font-semibold leading-tight">Encrypted Session</span>
              <span className="mt-0.5 text-[10px] text-gray-300 font-normal">Protected sign-in</span>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: GATED AUTHENTICATION CARD */}
      <div className="flex flex-col justify-between rounded-[28px] border border-[#E5E7EB] bg-white p-7 shadow-xs lg:col-span-6">
        {isVerifyingGate && (
          <div className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-xs font-medium text-indigo-700" role="status" aria-live="polite">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Checking secure sign-in context...</span>
          </div>
        )}
        {!isVerifyingGate && !isGateValid && gateMessage && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800" role="status" aria-live="polite">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>{gateMessage}</span>
          </div>
        )}
        <div className="flex flex-col justify-between h-full space-y-4">
          {/* Secure QR login experience */}
            {/* Header */}
            <div className="text-center">
              {ownerName && (
                <span className="inline-block rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200 mb-1">
                  Welcome, {ownerName}
                </span>
              )}
              <h2 className="text-2xl font-bold tracking-tight text-[#111827]">
                Login to Casahost
              </h2>
              <p className="mt-1 text-xs text-[#6B7280]">
                Passwordless authentication via trusted CASAHOST Mobile.
              </p>
              {temporaryCodeEnabled && (
                <div className="mx-auto mt-4 flex max-w-xs rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-1" role="tablist" aria-label="Sign-in method">
                  <button type="button" role="tab" aria-selected={loginMode === 'QR'} onClick={() => setLoginMode('QR')} className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${loginMode === 'QR' ? 'bg-white text-[#4F46E5] shadow-xs' : 'text-[#6B7280]'}`}>Secure QR</button>
                  <button type="button" role="tab" aria-selected={loginMode === 'TEMPORARY_CODE'} onClick={() => setLoginMode('TEMPORARY_CODE')} className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${loginMode === 'TEMPORARY_CODE' ? 'bg-white text-[#4F46E5] shadow-xs' : 'text-[#6B7280]'}`}>Temporary code</button>
                </div>
              )}
            </div>

            <>
                <div className="my-2 flex flex-col items-center justify-center">
                  <div className="relative p-4">
                    <div className="absolute top-0 left-0 h-7 w-7 rounded-tl-2xl border-t-[3px] border-l-[3px] border-[#4F46E5]" />
                    <div className="absolute top-0 right-0 h-7 w-7 rounded-tr-2xl border-t-[3px] border-r-[3px] border-[#4F46E5]" />
                    <div className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-2xl border-b-[3px] border-l-[3px] border-[#4F46E5]" />
                    <div className="absolute bottom-0 right-0 h-7 w-7 rounded-br-2xl border-b-[3px] border-r-[3px] border-[#4F46E5]" />
                    <div className="flex h-40 w-40 items-center justify-center rounded-xl bg-white p-2 shadow-xs overflow-hidden">
                      {isQrLoading ? (
                        <div className="flex flex-col items-center justify-center gap-2 text-gray-400">
                          <Loader2 className="h-8 w-8 animate-spin text-[#4F46E5]" />
                          <span className="text-[10px] font-medium text-gray-500">Generating QR...</span>
                        </div>
                      ) : qrStatus === 'EXPIRED' ? (
                        <div className="flex flex-col items-center justify-center gap-2 text-center p-2">
                          <span className="text-xs font-semibold text-rose-600">QR Expired</span>
                          <button
                            type="button"
                            onClick={() => void initQrChallenge(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-2.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-indigo-700 transition-colors"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Refresh QR</span>
                          </button>
                        </div>
                      ) : qrStatus === 'REJECTED' ? (
                        <div className="flex flex-col items-center justify-center gap-2 text-center p-2">
                          <XCircle className="h-7 w-7 text-rose-600" />
                          <span className="text-xs font-semibold text-rose-600">Declined</span>
                          <button
                            type="button"
                            onClick={() => void initQrChallenge(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-2.5 py-1 text-xs font-medium text-white shadow-xs hover:bg-indigo-700 transition-colors"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Try Again</span>
                          </button>
                        </div>
                      ) : qrCodeDataUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={qrCodeDataUrl}
                          alt="Casahost Login QR Code"
                          className="h-full w-full object-contain rounded-lg"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-2 text-gray-400">
                          <Loader2 className="h-8 w-8 animate-spin text-[#4F46E5]" />
                        </div>
                      )}
                    </div>
                  </div>

                  {qrError ? (
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>{qrError}</span>
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-[#4B5563]">
                      <Smartphone className="h-4 w-4 text-[#6B7280]" />
                      <span>Scan with Casahost mobile app</span>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#EEF2F6] bg-[#F8FAFC] p-3.5">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="space-y-2 md:col-span-7">
                      {steps.map((step, idx) => (
                        <div key={step.title} className="flex items-start gap-2.5">
                          <div className="mt-0.5 flex flex-col items-center">
                            {qrTimelineMarker(qrStatus, idx) === 'active' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5]" />
                            ) : qrTimelineMarker(qrStatus, idx) === 'complete' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                            ) : (
                              <div className="h-3 w-3 rounded-full border-2 border-gray-300" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-gray-800">{step.title}</div>
                            <div className="text-[10px] text-gray-500 leading-tight">{step.description}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col items-center justify-center rounded-xl bg-[#EEF2FF] p-3 text-center md:col-span-5 border border-indigo-100">
                      <span className="text-[10px] font-semibold text-[#4F46E5]">Expires in</span>
                      <span className="my-0.5 text-xl font-bold tracking-wider text-[#4F46E5]">
                        {isQrLoading ? '--:--' : formatQrTime(timeLeft)}
                      </span>
                      <div className="w-full bg-indigo-200/60 h-1 rounded-full overflow-hidden my-0.5">
                        <div
                          className="bg-[#4F46E5] h-full transition-all duration-1000"
                          style={{ width: `${isQrLoading ? 0 : Math.min(100, Math.max(0, (timeLeft / (qrTotalDuration || 1)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {loginMode === 'TEMPORARY_CODE' && (
                  <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 text-[#4F46E5]" />
                      <span className="text-sm font-semibold text-[#1F2937]">Use a temporary code</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">Scan this request with your CASAHOST Mobile app, then enter the 8-digit code it gives you.</p>
                    <label htmlFor="temporary-web-code" className="sr-only">Eight digit temporary code</label>
                    <input
                      id="temporary-web-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      // Allow a pasted presentation such as "1234 5678"
                      // through the browser input boundary; state still keeps
                      // the canonical eight-digit string below.
                      maxLength={11}
                      value={temporaryCode}
                      onChange={(event) => setTemporaryCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                      placeholder="••••••••"
                      className="mt-3 w-full rounded-xl border border-indigo-200 bg-white px-4 py-3 text-center text-xl font-bold tracking-[0.35em] text-[#111827] outline-none ring-indigo-500 focus:ring-2"
                    />
                    {temporaryCodeError && <p className="mt-2 text-xs font-medium text-rose-600" role="alert">{temporaryCodeError}</p>}
                    <button type="button" disabled={temporaryCodeLoading || temporaryCode.length !== 8 || qrStatus === 'EXPIRED'} onClick={() => void verifyTemporaryCode()} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F46E5] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                      {temporaryCodeLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{temporaryCodeLoading ? 'Verifying…' : 'Verify code'}</span>
                    </button>
                  </div>
                )}
            </>

            {/* Support Footer */}
            <div className="flex items-center justify-between rounded-2xl border border-[#EEF2F6] bg-[#F8FAFC] p-3">
              <div className="flex items-center gap-2">
                <Headphones className="h-4 w-4 text-gray-500" />
                <span className="text-xs font-semibold text-[#1F2937]">Need sign-in help?</span>
              </div>
              <button
                type="button"
                className="flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <Mail className="h-3.5 w-3.5 text-gray-500" />
                <span>Support</span>
              </button>
            </div>
            </div>
          </div>
      </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="flex h-96 w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#4F46E5]" />
      </div>
    }>
      <LoginContent />
    </Suspense>
  );
}
