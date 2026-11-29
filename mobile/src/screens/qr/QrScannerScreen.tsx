/**
 * CASAHOST Owner Mobile — secure Web Login QR scanner.
 *
 * The QR code is only a scan locator. A logged-in Owner and the enrolled
 * trusted device are required before the challenge can be bound or approved.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCameraPermissions, CameraView } from 'expo-camera';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowLeft,
  ChevronRight,
  Flashlight,
  MoreHorizontal,
  ShieldCheck,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authService } from '../../auth/auth-service';
import { APPROVAL_KEY_ALGORITHM, ensureApprovalPublicKey } from '../../auth/device-approval-keys';
import { parseOwnerQrPayload } from '../../auth/qr-parser';
import { useAuthStore } from '../../auth/auth-store';
import { CasaFloatingToast } from '../../design-system/components/CasaFloatingToast';
import type { ToastVariant } from '../../design-system/components/CasaToast';
import { RootStackParamList } from '../../navigation/types';
import { startDevTrace } from '../../performance/dev-trace';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

/** Do not expose transport, server, or credential details to an Owner. */
export function qrUserMessage(error: unknown, fallback = 'That login code is not available. Please try again.'): string {
  const candidate = error as { statusCode?: number; errorCode?: string; code?: string } | null;
  const errorCode = (candidate?.errorCode ?? candidate?.code ?? '').toUpperCase();
  if (candidate?.statusCode === 401) return 'Your secure session has expired. Please sign in again.';
  if (candidate?.statusCode === 403) return 'This login request cannot be approved from your account.';
  if (candidate?.statusCode === 503 || errorCode === 'APPROVAL_KEY_UNAVAILABLE' || errorCode === 'NATIVE_MODULE_UNAVAILABLE') {
    return 'Secure approval isn’t available in this build.';
  }
  if (errorCode === 'UNTRUSTED_DEVICE' || errorCode === 'DEVICE_REVOKED' || errorCode === 'TRUSTED_DEVICE_NOT_FOUND') {
    return 'This device is no longer enrolled for secure approval.';
  }
  if (candidate?.statusCode === 404 || candidate?.statusCode === 410 || candidate?.statusCode === 409) {
    return 'This login request is no longer available.';
  }
  if (candidate?.statusCode === 429) return 'Too many attempts. Please wait a moment and try again.';
  if (errorCode === 'QR_PURPOSE_MISMATCH') return 'This login code is for a different sign-in option.';
  if (candidate?.statusCode === 0 || candidate?.errorCode === 'OFFLINE_REJECTED') {
    return 'We could not connect securely. Check your connection and try again.';
  }
  return fallback;
}

export const QrScannerScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const route = useRoute<import('@react-navigation/native').RouteProp<RootStackParamList, 'QrScanner'>>();
  const temporaryCodeMode = route.params?.returnToTemporaryCode === true;
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const trustedDeviceId = useAuthStore((state) => state.trustedDeviceId);
  const [torchOn, setTorchOn] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [toast, setToast] = useState<{ id: number; title: string; message: string; variant: ToastVariant } | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scannedLockRef = useRef(false);
  const navigatedRef = useRef(false);
  const mountedRef = useRef(true);
  const toastIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  // A screen can be revisited after an approval. Reset the frame lock only
  // when it is focused again, never while the scan request is in flight.
  useEffect(() => {
    if (!isFocused) return;
    scannedLockRef.current = false;
    navigatedRef.current = false;
  }, [isFocused]);

  const resetAfterFailure = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      scannedLockRef.current = false;
      setIsProcessing(false);
    }, 1600);
  }, []);

  const showToast = useCallback((title: string, message: string, variant: ToastVariant = 'error') => {
    if (!mountedRef.current) return;
    setToast({ id: ++toastIdRef.current, title, message, variant });
  }, []);

  const handleBarcodeScanned = useCallback(async ({ data }: { data: string }) => {
    if (scannedLockRef.current || !isFocused) return;

    const trace = startDevTrace('qr.scan');

    const parsed = parseOwnerQrPayload(data);
    trace.mark('parsed');
    if (!parsed.valid || !parsed.challengeId) {
      scannedLockRef.current = true;
      showToast('Couldn’t scan code', 'That QR code is not a CASAHOST login code.');
      trace.finish('failure');
      resetAfterFailure();
      return;
    }

    scannedLockRef.current = true;
    setIsProcessing(true);

    try {
      const pairingQr = parsed.kind === 'TEMPORARY_CODE_PAIRING';
      // The server-issued payload purpose is authoritative. A temporary
      // pairing QR never enters the secure-signature path, and a secure QR
      // cannot be treated as a temporary-code request.
      if (temporaryCodeMode !== pairingQr) {
        throw { errorCode: 'QR_PURPOSE_MISMATCH' };
      }
      if (!trustedDeviceId) {
        throw { errorCode: 'NO_TRUSTED_DEVICE' };
      }

      if (pairingQr) {
        // Temporary-code pairing is already authorized by the authenticated
        // Owner session and the server verifies ownership + ACTIVE status for
        // the supplied device.  Avoid a redundant trusted-device list GET on
        // the critical scan path; it added a full network round trip before
        // navigation and could race a stale cache.  Secure QR approval still
        // performs the list read below because it needs approval-key metadata.
        trace.mark('pairing-request');
        await authService.bindTemporaryCodeChallenge(parsed.challengeId, trustedDeviceId);
        trace.mark('paired');
        if (!mountedRef.current || navigatedRef.current) {
          trace.finish('cancelled');
          return;
        }
        navigatedRef.current = true;
        navigation.navigate('WebSignInCode', { challengeId: parsed.challengeId });
        trace.finish('success');
        return;
      }

      // Activation on a non-native build may have completed before the OS
      // keystore was available. Retry only missing-key enrollment here; never
      // rotate an existing approval key on every scan or login.
      const devices = await authService.listTrustedDevices();
      const trustedDevice = devices.find((device) => device.id === trustedDeviceId);
      if (!trustedDevice || trustedDevice.status !== 'ACTIVE') {
        throw { errorCode: 'TRUSTED_DEVICE_NOT_FOUND' };
      }
      if (!trustedDevice.approvalKeyId) {
        const publicKey = await ensureApprovalPublicKey();
        await authService.registerApprovalKey(trustedDeviceId, publicKey, APPROVAL_KEY_ALGORITHM);
      }
      await authService.markChallengeScanned(parsed.challengeId, trustedDeviceId);
      if (!mountedRef.current || navigatedRef.current) {
        trace.finish('cancelled');
        return;
      }
      navigatedRef.current = true;
      navigation.navigate('WebLoginApproval', { challengeId: parsed.challengeId });
      trace.finish('success');
    } catch (error: unknown) {
      trace.finish('failure');
      if (!mountedRef.current) return;
      showToast('Couldn’t scan code', qrUserMessage(error, 'This device is not ready to approve web logins.'));
      resetAfterFailure();
    }
  }, [isFocused, navigation, resetAfterFailure, showToast, temporaryCodeMode, trustedDeviceId]);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Main', { screen: 'Home' });
  };

  const cameraContent = permission === null ? (
    <View style={styles.stateContainer} testID="qr-camera-loading">
      <ActivityIndicator color="#FF5A0A" />
      <Text style={styles.stateTitle}>Getting the camera ready</Text>
      <Text style={styles.stateBody}>Secure scanning will be available in a moment.</Text>
    </View>
  ) : !permission.granted ? (
    <View style={styles.stateContainer} testID="qr-camera-permission">
      <View style={styles.cameraStateIcon}><ShieldCheck size={28} color="#FF5A0A" /></View>
      <Text style={styles.stateTitle}>Camera access needed</Text>
      <Text style={styles.stateBody}>Allow camera access to scan a CASAHOST Web login code.</Text>
      <TouchableOpacity
        style={styles.permissionButton}
        onPress={() => (permission.canAskAgain ? requestPermission() : Linking.openSettings())}
        accessibilityRole="button"
        accessibilityLabel={permission.canAskAgain ? 'Allow camera access' : 'Open camera settings'}
      >
        <Text style={styles.permissionButtonText}>{permission.canAskAgain ? 'Allow Camera Access' : 'Open Settings'}</Text>
      </TouchableOpacity>
    </View>
  ) : cameraError ? (
    <View style={styles.stateContainer} testID="qr-camera-unavailable">
      <View style={styles.cameraStateIcon}><ShieldCheck size={28} color="#FF5A0A" /></View>
      <Text style={styles.stateTitle}>Camera unavailable</Text>
      <Text style={styles.stateBody}>We could not start the camera. Check your device settings and try again.</Text>
      <TouchableOpacity style={styles.permissionButton} onPress={() => setCameraError(false)} accessibilityRole="button">
        <Text style={styles.permissionButtonText}>Try Again</Text>
      </TouchableOpacity>
    </View>
  ) : (
    <CameraView
      style={StyleSheet.absoluteFill}
      facing="back"
      enableTorch={torchOn}
      onMountError={() => setCameraError(true)}
      onBarcodeScanned={isFocused ? handleBarcodeScanned : undefined}
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
    >
      <View style={styles.viewfinderOverlay} pointerEvents="none">
        <View style={[styles.cornerBracket, styles.topLeft]} />
        <View style={[styles.cornerBracket, styles.topRight]} />
        <View style={[styles.cornerBracket, styles.bottomLeft]} />
        <View style={[styles.cornerBracket, styles.bottomRight]} />
        {isProcessing ? (
          <View style={styles.processingOverlay}>
            <ActivityIndicator size="large" color="#FF6A00" />
            <Text style={styles.processingText}>Securing login request…</Text>
          </View>
        ) : null}
      </View>
      <TouchableOpacity
        style={styles.torchPill}
        onPress={() => setTorchOn((value) => !value)}
        accessibilityRole="button"
        accessibilityLabel={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
      >
        <Flashlight size={15} color="#17191D" />
        <Text style={styles.torchText}>{torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}</Text>
      </TouchableOpacity>
    </CameraView>
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <TouchableOpacity style={styles.headerButton} onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back">
          <ArrowLeft size={20} color="#17191D" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>QR Scanner</Text>
        <TouchableOpacity style={styles.headerButton} accessibilityRole="button" accessibilityLabel="More options" disabled>
          <MoreHorizontal size={20} color="#9CA3AF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.contentContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.scanCard}>
          <Text style={styles.cardTitle}>Scan QR Code</Text>
          <Text style={styles.cardSubtitle}>Scan the QR code displayed on your{`\n`}desktop to sign in securely.</Text>
          <View style={styles.cameraFrame}>{cameraContent}</View>
        </View>

        <View style={styles.infoCard}>
          <View style={styles.infoHeader}>
            <View style={styles.infoIcon}><ShieldCheck size={18} color="#FF5A0A" /></View>
            <Text style={styles.infoTitle}>How it works</Text>
          </View>
          <View style={styles.steps}>
            <Text style={styles.step}><Text style={styles.stepNumber}>1.</Text> Open CASAHOST Web on your desktop</Text>
            <Text style={styles.step}><Text style={styles.stepNumber}>2.</Text> Choose secure QR sign in</Text>
            <Text style={styles.step}><Text style={styles.stepNumber}>3.</Text> Scan the code to review the request</Text>
          </View>
        </View>

        <View style={styles.secureNote}>
          <Text style={styles.secureNoteTitle}>Your approval stays with you</Text>
          <Text style={styles.secureNoteBody}>Only your signed approval can continue this login. Never share a QR code.</Text>
          <ChevronRight size={16} color="#FF5A0A" />
        </View>
      </ScrollView>

      {toast ? (
        <CasaFloatingToast
          key={toast.id}
          testID="qr-toast"
          title={toast.title}
          message={toast.message}
          variant={toast.variant}
          onDismiss={() => setToast((current) => current?.id === toast.id ? null : current)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8F9FA' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12 },
  headerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6E8EC', justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#17191D' },
  content: { flex: 1 },
  contentContainer: { paddingHorizontal: 20 },
  scanCard: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 18, borderWidth: 1, borderColor: '#ECEEF2', shadowColor: '#17191D', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.05, shadowRadius: 18, elevation: 2 },
  cardTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: '#17191D', textAlign: 'center' },
  cardSubtitle: { marginTop: 4, marginBottom: 16, fontSize: 14, lineHeight: 21, color: '#676E7D', textAlign: 'center' },
  cameraFrame: { height: 300, overflow: 'hidden', borderRadius: 24, backgroundColor: '#17202B', position: 'relative' },
  viewfinderOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  cornerBracket: { position: 'absolute', width: 34, height: 34, borderColor: '#FF6A00' },
  topLeft: { top: 34, left: 34, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 9 },
  topRight: { top: 34, right: 34, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 9 },
  bottomLeft: { bottom: 62, left: 34, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 9 },
  bottomRight: { bottom: 62, right: 34, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 9 },
  torchPill: { position: 'absolute', alignSelf: 'center', bottom: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 24, paddingHorizontal: 18, paddingVertical: 10 },
  torchText: { fontSize: 12, fontWeight: '700', color: '#17191D' },
  processingOverlay: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15,18,22,0.72)', padding: 22, borderRadius: 18 },
  processingText: { marginTop: 10, color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22 },
  cameraStateIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#FFF4ED', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  stateTitle: { fontSize: 15, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  stateBody: { marginTop: 6, maxWidth: 250, fontSize: 12.5, lineHeight: 18, color: '#D8DEE8', textAlign: 'center' },
  permissionButton: { marginTop: 16, backgroundColor: '#FF5A0A', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  permissionButtonText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  infoCard: { marginTop: 14, backgroundColor: '#FFFFFF', borderRadius: 28, padding: 20, borderWidth: 1, borderColor: '#ECEEF2' },
  infoHeader: { flexDirection: 'row', alignItems: 'center' },
  infoIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#FFF4ED', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  infoTitle: { fontSize: 16, fontWeight: '800', color: '#17191D' },
  steps: { marginTop: 14, gap: 10 },
  step: { fontSize: 13, lineHeight: 20, color: '#5F6674' },
  stepNumber: { color: '#FF5A0A', fontWeight: '800' },
  secureNote: { marginTop: 14, paddingHorizontal: 8, paddingVertical: 8, flexDirection: 'row', alignItems: 'center' },
  secureNoteTitle: { flex: 1, fontSize: 12.5, fontWeight: '800', color: '#17191D' },
  secureNoteBody: { display: 'none' },
});
