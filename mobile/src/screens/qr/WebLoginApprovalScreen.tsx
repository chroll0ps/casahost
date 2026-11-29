/**
 * CASAHOST Owner Mobile — Web Login approval.
 *
 * The server-issued approval payload is used only as an input to the native
 * device-bound signer. It is deliberately never rendered or logged here.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Check,
  Globe2,
  Laptop2,
  MoreHorizontal,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react-native';

import { authService } from '../../auth/auth-service';
import { signApprovalPayload } from '../../auth/device-approval-keys';
import { ChallengeStatusType, OwnerChallengePreviewResponse } from '../../auth/types';
import { CasaFloatingToast } from '../../design-system/components/CasaFloatingToast';
import type { ToastVariant } from '../../design-system/components/CasaToast';
import { RootStackParamList } from '../../navigation/types';

type Navigation = NativeStackNavigationProp<RootStackParamList>;
type ApprovalRoute = RouteProp<RootStackParamList, 'WebLoginApproval'>;

const TERMINAL_STATUSES: ReadonlySet<ChallengeStatusType> = new Set([
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'CONSUMED',
]);

export function approvalStatusLabel(status?: ChallengeStatusType): string {
  switch (status) {
    case 'APPROVED': return 'Approval accepted';
    case 'REJECTED': return 'Request denied';
    case 'EXPIRED': return 'Request expired';
    case 'CONSUMED': return 'Request already used';
    case 'SCANNED': return 'Awaiting your approval';
    case 'PENDING': return 'Waiting for secure scan';
    default: return 'Login request';
  }
}

export function approvalUserMessage(error: unknown, fallback = 'This login request is no longer available.'): string {
  const candidate = error as { statusCode?: number; errorCode?: string; code?: string } | null;
  const errorCode = (candidate?.errorCode ?? candidate?.code ?? '').toUpperCase();
  if (candidate?.statusCode === 401) return 'Your secure session has expired. Please sign in again.';
  if (candidate?.statusCode === 403) return 'This login request cannot be approved from your account.';
  if (candidate?.statusCode === 503 || errorCode === 'APPROVAL_KEY_UNAVAILABLE' || errorCode === 'NATIVE_MODULE_UNAVAILABLE') {
    return 'Secure approval isn’t available in this build.';
  }
  if (candidate?.statusCode === 404 || candidate?.statusCode === 409 || candidate?.statusCode === 410) {
    return 'This login request is no longer available.';
  }
  if (candidate?.statusCode === 429) return 'Too many attempts. Please wait a moment and try again.';
  if (candidate?.statusCode === 0 || candidate?.errorCode === 'OFFLINE_REJECTED') {
    return 'We could not connect securely. Check your connection and try again.';
  }
  return fallback;
}

function formatDate(value?: string): string | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

function statusTone(status?: ChallengeStatusType): { variant: ToastVariant; color: string; background: string } {
  if (status === 'APPROVED') return { variant: 'success', color: '#15803D', background: '#EDF8F1' };
  if (status === 'REJECTED' || status === 'EXPIRED' || status === 'CONSUMED') {
    return { variant: 'warning', color: '#B45309', background: '#FFF7ED' };
  }
  return { variant: 'info', color: '#2563EB', background: '#EFF6FF' };
}

export const WebLoginApprovalScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const route = useRoute<ApprovalRoute>();
  const isFocused = useIsFocused();
  const challengeId = route.params?.challengeId ?? '';

  const [preview, setPreview] = useState<OwnerChallengePreviewResponse | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(Boolean(challengeId));
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [toast, setToast] = useState<{ id: number; title: string; message: string; variant: ToastVariant } | null>(() => (
    challengeId ? null : { id: 1, title: 'Couldn’t complete request', message: 'This login request is unavailable.', variant: 'error' }
  ));
  const mountedRef = useRef(true);
  const previewRef = useRef<OwnerChallengePreviewResponse | null>(null);
  const refreshFlightRef = useRef(false);
  const toastIdRef = useRef(challengeId ? 0 : 1);
  const scanFeedbackShownRef = useRef(false);
  const lastAppStateRef = useRef<AppStateStatus>(AppState.currentState);
  const [clockMs, setClockMs] = useState(() => Date.now());

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const showToast = useCallback((title: string, message: string, variant: ToastVariant = 'error') => {
    if (!mountedRef.current) return;
    setToast({ id: ++toastIdRef.current, title, message, variant });
  }, []);

  const refreshPreview = useCallback(async () => {
    if (!challengeId || refreshFlightRef.current) return;
    refreshFlightRef.current = true;
    try {
      const result = await authService.getChallengePreview(challengeId);
      if (!mountedRef.current) return;
      previewRef.current = result;
      setPreview(result);
      if (result.status === 'SCANNED' && !scanFeedbackShownRef.current) {
        scanFeedbackShownRef.current = true;
        showToast('Code scanned', 'Review the sign-in request.', 'success');
      }
    } catch (error: unknown) {
      if (mountedRef.current && !previewRef.current) showToast('Couldn’t complete request', approvalUserMessage(error));
    } finally {
      refreshFlightRef.current = false;
      if (mountedRef.current) setIsLoadingPreview(false);
    }
  }, [challengeId, showToast]);

  useEffect(() => {
    const initialRefresh = setTimeout(() => void refreshPreview(), 0);
    return () => clearTimeout(initialRefresh);
  }, [refreshPreview]);

  useEffect(() => {
    if (!isFocused) return;
    const timer = setInterval(() => setClockMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isFocused]);

  // The approval screen intentionally uses the existing REST endpoints. It
  // refreshes while the request is actionable and when returning foreground,
  // without opening a second realtime connection.
  useEffect(() => {
    if (!isFocused) return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasBackgrounded = /inactive|background/.test(lastAppStateRef.current);
      lastAppStateRef.current = nextState;
      if (nextState === 'active' && wasBackgrounded) void refreshPreview();
    });
    return () => subscription.remove();
  }, [isFocused, refreshPreview]);

  useEffect(() => {
    const status = preview?.status;
    const expiresAt = preview?.expiresAt ? Date.parse(preview.expiresAt) : NaN;
    const actionable = Boolean(preview && Number.isFinite(expiresAt) && (!status || !TERMINAL_STATUSES.has(status)) && expiresAt > Date.now());
    if (!isFocused || !actionable) return;
    const timer = setInterval(() => void refreshPreview(), 5000);
    return () => clearInterval(timer);
  }, [isFocused, preview, refreshPreview]);

  const expiry = preview?.expiresAt ? Date.parse(preview.expiresAt) : NaN;
  const isExpired = !Number.isFinite(expiry) || expiry <= clockMs;
  const isTerminal = Boolean(preview && TERMINAL_STATUSES.has(preview.status));
  const canApprove = Boolean(
    preview?.status === 'SCANNED' && preview.approvalPayload && preview.trustedDeviceId && !isExpired && !isTerminal && !isApproving && !isRejecting
  );
  const tone = statusTone(preview?.status);
  const statusText = isExpired && !isTerminal ? 'Request expired' : approvalStatusLabel(preview?.status);

  const handleApprove = async () => {
    if (!canApprove || !preview || !challengeId) return;
    setIsApproving(true);
    try {
      // The native provider performs device authentication and signs the exact
      // server-issued payload. No local PIN, QR token, or boolean is accepted.
      const signature = await signApprovalPayload(preview.approvalPayload);
      await authService.approveChallenge(
        challengeId,
        preview.trustedDeviceId,
        preview.approvalPayload,
        signature,
      );
      if (mountedRef.current) {
        setPreview({ ...preview, status: 'APPROVED' });
        showToast('Approval accepted', 'Return to your browser to continue signing in.', 'success');
      }
      void refreshPreview();
    } catch (error: unknown) {
      if (mountedRef.current) showToast('Couldn’t complete request', approvalUserMessage(error, 'Approval could not be completed on this device.'));
    } finally {
      if (mountedRef.current) setIsApproving(false);
    }
  };

  const handleReject = async () => {
    if (isApproving || isRejecting || !preview || !challengeId || isExpired || isTerminal) return;
    setIsRejecting(true);
    try {
      await authService.rejectChallenge(challengeId);
      if (mountedRef.current) {
        setPreview({ ...preview, status: 'REJECTED' });
        showToast('Request denied', 'The browser will remain signed out.', 'info');
      }
      void refreshPreview();
    } catch (error: unknown) {
      if (mountedRef.current) showToast('Couldn’t complete request', approvalUserMessage(error, 'The login request could not be denied.'));
    } finally {
      if (mountedRef.current) setIsRejecting(false);
    }
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Main', { screen: 'Home' });
  };

  const createdDate = formatDate(preview?.createdAt);
  const expiresDate = formatDate(preview?.expiresAt);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <TouchableOpacity style={styles.headerButton} onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back">
          <ArrowLeft size={20} color="#17191D" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Web Login Approval</Text>
        <TouchableOpacity style={styles.headerButton} accessibilityRole="button" accessibilityLabel="More options" disabled>
          <MoreHorizontal size={20} color="#9CA3AF" />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <View style={styles.heroLaptop}><Laptop2 size={52} color="#20242B" strokeWidth={1.4} /></View>
          <View style={styles.heroConnector}><ShieldCheck size={22} color="#FF5A0A" /></View>
          <View style={styles.heroPhone}><Smartphone size={40} color="#20242B" strokeWidth={1.5} /></View>
          <Text style={styles.heroCaption}>A secure sign-in is waiting for your approval</Text>
        </View>

        <View style={styles.detailsCard}>
          <View style={styles.cardHeadingRow}>
            <Text style={styles.cardTitle}>Login Request</Text>
            <View style={[styles.statusChip, { backgroundColor: tone.background }]}>
              <View style={[styles.statusDot, { backgroundColor: tone.color }]} />
              <Text style={[styles.statusChipText, { color: tone.color }]}>{statusText}</Text>
            </View>
          </View>
          <View style={styles.requestRow}>
            <View style={styles.requestIcon}><Globe2 size={22} color="#4285F4" /></View>
            <View style={styles.requestText}>
              <Text style={styles.requestTitle}>CASAHOST Web</Text>
              <Text style={styles.requestSubtitle}>Secure browser sign-in</Text>
            </View>
          </View>

          {isLoadingPreview ? (
            <View style={styles.loadingRow} testID="approval-loading"><ActivityIndicator color="#FF5A0A" /><Text style={styles.loadingText}>Loading secure request…</Text></View>
          ) : preview ? (
            <View style={styles.metaList}>
              {createdDate ? <MetaRow label="Requested" value={createdDate} /> : null}
              {expiresDate ? <MetaRow label="Expires" value={expiresDate} /> : null}
              {preview.trustedDeviceName ? <MetaRow label="Trusted device" value={preview.trustedDeviceName} /> : null}
            </View>
          ) : null}
        </View>

        <View style={styles.securityNotice}>
          <ShieldCheck size={24} color="#169447" />
          <View style={styles.noticeText}>
            <Text style={styles.noticeTitle}>Secure Login</Text>
            <Text style={styles.noticeBody}>Approve only if you started this sign-in on your own computer.</Text>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            testID="approve-login"
            style={[styles.approveButton, !canApprove && styles.disabledButton]}
            onPress={handleApprove}
            disabled={!canApprove}
            accessibilityRole="button"
            accessibilityLabel={isApproving ? 'Approving login' : statusText === 'Approval accepted' ? 'Login approved' : 'Approve login'}
            accessibilityState={{ disabled: !canApprove, busy: isApproving }}
          >
            {isApproving ? <ActivityIndicator color="#FFFFFF" /> : <><Check size={19} color="#FFFFFF" /><Text style={styles.approveText}>{statusText === 'Approval accepted' ? 'Login Approved' : 'Approve Login'}</Text></>}
          </TouchableOpacity>
          <TouchableOpacity
            testID="deny-login"
            style={[styles.denyButton, (isApproving || isRejecting || isExpired || isTerminal || !preview) && styles.disabledButton]}
            onPress={handleReject}
            disabled={isApproving || isRejecting || isExpired || isTerminal || !preview}
            accessibilityRole="button"
            accessibilityLabel={isRejecting ? 'Denying login' : statusText === 'Request denied' ? 'Login denied' : 'Deny login'}
            accessibilityState={{ disabled: isApproving || isRejecting || isExpired || isTerminal || !preview, busy: isRejecting }}
          >
            {isRejecting ? <ActivityIndicator color="#17191D" /> : <><X size={19} color="#17191D" /><Text style={styles.denyText}>{statusText === 'Request denied' ? 'Login Denied' : 'Deny Login'}</Text></>}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {toast ? (
        <CasaFloatingToast
          key={toast.id}
          testID="approval-toast"
          title={toast.title}
          message={toast.message}
          variant={toast.variant}
          onDismiss={() => setToast((current) => current?.id === toast.id ? null : current)}
        />
      ) : null}
    </View>
  );
};

const MetaRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.metaRow}>
    <Text style={styles.metaLabel}>{label}</Text>
    <Text style={styles.metaValue} numberOfLines={2}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8F9FA' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12 },
  headerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6E8EC', justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#17191D' },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 28 },
  heroCard: { minHeight: 240, borderRadius: 28, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECEEF2', justifyContent: 'center', alignItems: 'center', padding: 22, position: 'relative', overflow: 'hidden' },
  heroLaptop: { width: 142, height: 92, borderRadius: 18, backgroundColor: '#F0F2F5', borderWidth: 2, borderColor: '#20242B', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-4deg' }], marginRight: 48 },
  heroPhone: { position: 'absolute', right: 52, top: 60, width: 64, height: 116, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: '#20242B', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '6deg' }] },
  heroConnector: { position: 'absolute', top: 92, left: '50%', marginLeft: -18, width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFF4ED', alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  heroCaption: { marginTop: 26, fontSize: 13, lineHeight: 19, fontWeight: '700', color: '#454C58', textAlign: 'center' },
  detailsCard: { marginTop: 14, backgroundColor: '#FFFFFF', borderRadius: 28, padding: 20, borderWidth: 1, borderColor: '#ECEEF2', shadowColor: '#17191D', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.04, shadowRadius: 18, elevation: 2 },
  cardHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 19, fontWeight: '800', color: '#17191D' },
  statusChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6, maxWidth: '54%' },
  statusDot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  statusChipText: { fontSize: 10.5, fontWeight: '800' },
  requestRow: { flexDirection: 'row', alignItems: 'center', marginTop: 19 },
  requestIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#EEF2FF', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  requestText: { flex: 1 },
  requestTitle: { fontSize: 15, fontWeight: '800', color: '#17191D' },
  requestSubtitle: { marginTop: 3, fontSize: 12, color: '#717784' },
  loadingRow: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 9 },
  loadingText: { fontSize: 12, color: '#717784' },
  metaList: { marginTop: 17, borderTopWidth: 1, borderTopColor: '#F0F1F4', paddingTop: 9 },
  metaRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, borderBottomWidth: 1, borderBottomColor: '#F5F5F6' },
  metaLabel: { fontSize: 13, color: '#717784' },
  metaValue: { flex: 1, fontSize: 13, fontWeight: '700', color: '#17191D', textAlign: 'right' },
  securityNotice: { marginTop: 14, borderRadius: 24, padding: 18, backgroundColor: '#EDF8F1', flexDirection: 'row', alignItems: 'flex-start' },
  noticeText: { flex: 1, marginLeft: 12 },
  noticeTitle: { fontSize: 14, fontWeight: '800', color: '#17191D' },
  noticeBody: { marginTop: 4, fontSize: 12.5, lineHeight: 18, color: '#4A5568' },
  actions: { marginTop: 16, gap: 10 },
  approveButton: { minHeight: 52, borderRadius: 27, backgroundColor: '#F4511E', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, shadowColor: '#F4511E', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 11, elevation: 4 },
  denyButton: { minHeight: 52, borderRadius: 27, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E3E5E8', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  disabledButton: { opacity: 0.52 },
  approveText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  denyText: { fontSize: 15, fontWeight: '700', color: '#17191D' },
});
