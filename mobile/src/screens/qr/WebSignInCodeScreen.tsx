import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clipboard, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Copy, KeyRound, QrCode, RefreshCw, ShieldCheck } from 'lucide-react-native';
import { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { authService } from '../../auth/auth-service';
import { useAuthStore } from '../../auth/auth-store';
import { CasaBottomNavigation, CasaFloatingToast, colors, typography } from '../../design-system';
import { startDevTrace } from '../../performance/dev-trace';

type Props = NativeStackScreenProps<RootStackParamList, 'WebSignInCode'>;
const DURATIONS = [30, 60, 120, 300, 600] as const;

function durationLabel(value: number): string {
  if (value < 60) return `${value}s`;
  return `${value / 60}m`;
}

function remainingSeconds(expiresAt?: string): number {
  if (!expiresAt) return 0;
  const ms = Date.parse(expiresAt) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
}

function traceTemporaryCodeMobile(phase: string, details: Record<string, unknown>): void {
  if (!__DEV__) return;
  // Development breakpoint only. Never print the raw temporary code or any
  // token; the metadata is sufficient to correlate a single challenge flow.
  console.info('[TEMP_CODE_TRACE_MOBILE]', phase, details);
}

export const WebSignInCodeScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const trustedDeviceId = useAuthStore((state) => state.trustedDeviceId);
  const challengeId = route.params?.challengeId ?? null;
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | undefined>();
  const [validity, setValidity] = useState<number>(120);
  const [status, setStatus] = useState<'NONE' | 'ACTIVE' | 'EXPIRED' | 'CONSUMED' | 'EXHAUSTED'>('NONE');
  const [remaining, setRemaining] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  // A ref closes the same-frame double-tap window before React has committed
  // the visual loading state. One deliberate tap can therefore issue only
  // one credential-generation request.
  const generatingRef = useRef(false);
  // A status read can still be in flight when the Owner taps Generate. Keep
  // that older response from clearing the freshly-issued code or restarting
  // the polling loop with stale state.
  const statusRequestRef = useRef(0);
  const [toast, setToast] = useState<{ id: number; title: string; message: string; variant: 'success' | 'error' | 'info' } | null>(null);
  const toastId = useRef(0);

  const showToast = useCallback((title: string, message: string, variant: 'success' | 'error' | 'info' = 'info') => {
    setToast({ id: ++toastId.current, title, message, variant });
  }, []);

  const loadStatus = useCallback(async () => {
    if (!challengeId) return;
    const requestId = ++statusRequestRef.current;
    try {
      const response = await authService.getTemporaryCodeStatus(challengeId);
      if (requestId !== statusRequestRef.current) return;
      setStatus(response.status);
      setExpiresAt(response.expiresAt);
      if (response.validitySeconds) setValidity(response.validitySeconds);
      setRemaining(remainingSeconds(response.expiresAt));
      if (response.status !== 'ACTIVE') setCode(null);
    } catch {
      // Keep the last safe state during a transient connection issue.
    }
  }, [challengeId]);

  useEffect(() => {
    if (!challengeId) return;
    const initial = setTimeout(() => void loadStatus(), 0);
    // Once a code is issued its expiry is already returned by the generate
    // response and the local countdown is authoritative for presentation.
    // Poll only while the paired request is waiting for its first code; this
    // avoids a permanent 2-second network loop on the code screen.
    const timer = status === 'NONE' ? setInterval(() => void loadStatus(), 5000) : null;
    return () => {
      clearTimeout(initial);
      if (timer) clearInterval(timer);
    };
  }, [challengeId, loadStatus, status]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => {
      const next = remainingSeconds(expiresAt);
      setRemaining(next);
      if (next === 0) setStatus((current) => current === 'ACTIVE' ? 'EXPIRED' : current);
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const generate = async () => {
    if (!challengeId || !trustedDeviceId || isGenerating || generatingRef.current) return;
    generatingRef.current = true;
    // Invalidate any pre-generation status request before changing the local
    // credential state. The generation response is the only source allowed
    // to publish the new code to this screen.
    statusRequestRef.current += 1;
    const trace = startDevTrace('temporary-code.generate');
    trace.mark('request');
    setIsGenerating(true);
    try {
      const response = await authService.generateTemporaryCode(challengeId, validity);
      trace.mark('response');
      // The server echoes the bound challenge so the code displayed here can
      // never drift onto a different pairing request after a remount or
      // delayed response.
      if (response.challengeId !== challengeId) {
        throw new Error('This sign-in request changed. Please scan the request again.');
      }
      // The server contract is an eight-digit string. Refuse malformed
      // responses instead of coercing through Number (which would drop a
      // leading zero and guarantee a verification mismatch).
      if (typeof response.code !== 'string' || !/^[0-9]{8}$/.test(response.code)) {
        throw new Error('The sign-in code response was not valid. Please try again.');
      }
      traceTemporaryCodeMobile('GENERATED', {
        challengeId,
        codeType: typeof response.code,
        codeLength: typeof response.code === 'string' ? response.code.length : null,
        asciiDigits: typeof response.code === 'string' && /^[0-9]{8}$/.test(response.code),
        expiresAt: response.expiresAt,
      });
      setCode(response.code);
      setExpiresAt(response.expiresAt);
      setRemaining(remainingSeconds(response.expiresAt));
      setStatus('ACTIVE');
      showToast('Sign-in code generated', 'Enter this temporary code on the CASAHOST Owner Platform.', 'success');
      trace.finish('success');
    } catch (error: unknown) {
      trace.finish('failure');
      const statusCode = (error as { statusCode?: number })?.statusCode;
      showToast('Couldn’t create a sign-in code', statusCode === 410 ? 'This request has expired. Start a new request.' : 'Please try again.', 'error');
    } finally {
      generatingRef.current = false;
      setIsGenerating(false);
    }
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      Clipboard.setString(code);
      showToast('Code copied', 'The temporary code is ready to paste on the web.', 'success');
    } catch {
      showToast('Code ready', 'Enter the code shown here on the web.', 'info');
    }
  };

  const displayCode = useMemo(() => code ? code.split('') : Array.from({ length: 8 }, () => '•'), [code]);
  const goBack = () => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main', { screen: 'Profile' });

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <TouchableOpacity style={styles.headerButton} onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"><ArrowLeft size={20} color={colors.textPrimary} /></TouchableOpacity>
        <View style={styles.headerCopy}><Text style={styles.headerTitle}>Web Sign-In Code</Text><Text style={styles.headerSubtitle}>Security &amp; Sessions</Text></View>
        <View style={styles.headerButtonPlaceholder} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom + 110, 128) }]}>
        {!challengeId ? (
          <View style={styles.emptyCard} testID="temporary-code-empty">
            <View style={styles.emptyIcon}><QrCode size={26} color={colors.primary} strokeWidth={1.8} /></View>
            <Text style={styles.emptyTitle}>Connect a web sign-in request</Text>
            <Text style={styles.emptyCopy}>Open the CASAHOST Owner Platform and choose “Use temporary code” to start a sign-in request.</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={() => navigation.navigate('QrScanner', { returnToTemporaryCode: true })} accessibilityRole="button" accessibilityLabel="Scan web sign-in request"><QrCode size={17} color="#FFFFFF" /><Text style={styles.primaryButtonText}>Scan request</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.codeCard} testID="temporary-code-card">
              <View style={styles.cardEyebrow}><View style={styles.cardIcon}><KeyRound size={18} color={colors.primary} /></View><Text style={styles.eyebrowText}>Temporary access</Text></View>
              <Text style={styles.cardTitle}>Your web sign-in code</Text>
              <Text style={styles.cardSubtitle}>Enter this one-time code on the CASAHOST Owner Platform.</Text>
              <View style={styles.codeRow}>{displayCode.map((digit, index) => <View key={`${index}-${digit}`} style={[styles.codeDigit, !code && styles.codeDigitEmpty]}><Text style={[styles.codeDigitText, !code && styles.codeDigitPlaceholder]}>{digit}</Text></View>)}</View>
              <View style={styles.expiryRow}><View><Text style={styles.expiryLabel}>{status === 'ACTIVE' && remaining > 0 ? 'Available for' : status === 'CONSUMED' ? 'Already used' : status === 'EXHAUSTED' ? 'No more attempts' : 'Ready to generate'}</Text><Text style={styles.expiryValue}>{status === 'ACTIVE' && remaining > 0 ? `${remaining}s` : '—'}</Text></View>{code ? <TouchableOpacity style={styles.copyButton} onPress={() => void copyCode()} accessibilityRole="button" accessibilityLabel="Copy sign-in code"><Copy size={16} color={colors.primary} /><Text style={styles.copyText}>Copy code</Text></TouchableOpacity> : null}</View>
            </View>

            <View style={styles.durationCard}>
              <View style={styles.durationHeading}><Text style={styles.sectionTitle}>Code validity</Text><Text style={styles.durationValue}>{durationLabel(validity)}</Text></View>
              <View style={styles.segmented}>{DURATIONS.map((item) => <TouchableOpacity key={item} onPress={() => setValidity(item)} style={[styles.segment, validity === item && styles.segmentActive]} accessibilityRole="button" accessibilityState={{ selected: validity === item }}><Text style={[styles.segmentText, validity === item && styles.segmentTextActive]}>{durationLabel(item)}</Text></TouchableOpacity>)}</View>
              <Text style={styles.helper}>A new code replaces the previous one immediately.</Text>
            </View>

            <View style={styles.securityCard}><View style={styles.securityIcon}><ShieldCheck size={20} color={colors.successText} /></View><View style={styles.securityCopy}><Text style={styles.securityTitle}>Protected for this request</Text><Text style={styles.securityBody}>This code works once, expires automatically, and stays connected to the browser you scanned.</Text></View></View>
            <TouchableOpacity style={[styles.generateButton, isGenerating && styles.buttonDisabled]} disabled={isGenerating || status === 'CONSUMED'} onPress={() => void generate()} accessibilityRole="button" accessibilityLabel="Generate a new sign-in code"><RefreshCw size={17} color={colors.primary} /><Text style={styles.generateText}>{isGenerating ? 'Creating code…' : 'Generate new code'}</Text></TouchableOpacity>
          </>
        )}
      </ScrollView>

      {toast ? <CasaFloatingToast key={toast.id} testID="temporary-code-toast" title={toast.title} message={toast.message} variant={toast.variant} durationMs={1000} onDismiss={() => setToast((current) => current?.id === toast.id ? null : current)} /> : null}
      <CasaBottomNavigation activeKey="Profile" onSelect={(key) => navigation.navigate('Main', { screen: key as keyof MainTabParamList })} />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F7F8' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 14 },
  headerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6E8EC', justifyContent: 'center', alignItems: 'center' },
  headerButtonPlaceholder: { width: 44, height: 44 },
  headerCopy: { alignItems: 'center' },
  headerTitle: { ...typography.cardHeading, fontSize: 18, color: colors.textPrimary },
  headerSubtitle: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
  content: { paddingHorizontal: 20, paddingTop: 6, gap: 14 },
  codeCard: { backgroundColor: '#FFFFFF', borderRadius: 26, padding: 20, borderWidth: 1, borderColor: '#ECEEF2', shadowColor: '#17191D', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.05, shadowRadius: 18, elevation: 2 },
  cardEyebrow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  cardIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#FFF1E9', alignItems: 'center', justifyContent: 'center' },
  eyebrowText: { ...typography.chip, color: colors.primary },
  cardTitle: { ...typography.screenHeading, fontSize: 24, lineHeight: 30, color: colors.textPrimary, marginTop: 16 },
  cardSubtitle: { ...typography.secondary, color: colors.textSecondary, marginTop: 5, lineHeight: 20 },
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 5, marginTop: 22 },
  codeDigit: { flex: 1, height: 48, borderRadius: 13, backgroundColor: '#FFF7F2', borderWidth: 1, borderColor: '#FFDCC8', alignItems: 'center', justifyContent: 'center' },
  codeDigitEmpty: { backgroundColor: '#F7F8FA', borderColor: '#E5E7EB' },
  codeDigitText: { fontSize: 24, lineHeight: 28, fontWeight: '800', color: colors.textPrimary, letterSpacing: 1 },
  codeDigitPlaceholder: { color: '#B7BDC7', fontSize: 20 },
  expiryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  expiryLabel: { ...typography.caption, color: colors.textMuted },
  expiryValue: { ...typography.cardHeading, fontSize: 17, color: colors.textPrimary, marginTop: 2 },
  copyButton: { flexDirection: 'row', gap: 7, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: '#FFF1E9' },
  copyText: { ...typography.chip, color: colors.primary },
  durationCard: { backgroundColor: '#FFFFFF', borderRadius: 22, padding: 17, borderWidth: 1, borderColor: '#ECEEF2' },
  durationHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { ...typography.cardHeading, fontSize: 15, color: colors.textPrimary },
  durationValue: { ...typography.chip, color: colors.primary },
  segmented: { flexDirection: 'row', backgroundColor: '#F5F6F8', borderRadius: 13, padding: 4, marginTop: 13 },
  segment: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  segmentActive: { backgroundColor: '#FFFFFF', shadowColor: '#17191D', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 5, elevation: 1 },
  segmentText: { ...typography.caption, color: colors.textMuted, fontWeight: '700' },
  segmentTextActive: { color: colors.primary },
  helper: { ...typography.caption, color: colors.textMuted, marginTop: 11 },
  securityCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F1FAF4', borderRadius: 20, padding: 16, borderWidth: 1, borderColor: '#D8F0DF' },
  securityIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#E0F5E7', alignItems: 'center', justifyContent: 'center' },
  securityCopy: { flex: 1 },
  securityTitle: { ...typography.cardHeading, fontSize: 14, color: colors.successText },
  securityBody: { ...typography.secondary, color: '#4C7659', marginTop: 3, lineHeight: 18 },
  generateButton: { minHeight: 54, borderRadius: 17, backgroundColor: '#FFF1E9', borderWidth: 1, borderColor: '#FFD8C2', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  generateText: { ...typography.cardHeading, color: colors.primary, fontSize: 14 },
  buttonDisabled: { opacity: 0.55 },
  emptyCard: { backgroundColor: '#FFFFFF', borderRadius: 26, borderWidth: 1, borderColor: '#ECEEF2', padding: 24, alignItems: 'center', shadowColor: '#17191D', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.05, shadowRadius: 18, elevation: 2 },
  emptyIcon: { width: 58, height: 58, borderRadius: 20, backgroundColor: '#FFF1E9', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { ...typography.cardHeading, fontSize: 17, color: colors.textPrimary, textAlign: 'center' },
  emptyCopy: { ...typography.secondary, color: colors.textSecondary, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  primaryButton: { marginTop: 20, minHeight: 48, borderRadius: 15, paddingHorizontal: 18, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryButtonText: { ...typography.cardHeading, color: '#FFFFFF', fontSize: 14 },
});
