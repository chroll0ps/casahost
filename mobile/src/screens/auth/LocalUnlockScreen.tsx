/**
 * CASAHOST Owner Mobile — Local Unlock Screen
 * 
 * Strict visual reconstruction of:
 * `design-reference v3/login_unlock.png`
 * 
 * Local gate around the remembered authenticated session. A valid local PIN
 * unlocks immediately when the server session is still valid; if that
 * session has expired, the store performs the accepted personal-PIN recovery
 * flow without exposing credentials in this screen.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Vibration,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScanFace, Delete } from 'lucide-react-native';
import { useAuthStore } from '../../auth/auth-store';
import { CasahostBrandLogo } from '../../components/brand/CasahostLogo';
import { CasaFloatingToast } from '../../design-system/components/CasaFloatingToast';
import { startDevTrace } from '../../performance/dev-trace';
import { preloadLocalUnlockMaterial } from '../../storage/local-pin';

export const LocalUnlockScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const [pinDigits, setPinDigits] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const pinDigitsRef = useRef<string[]>([]);
  const verifyingRef = useRef(false);

  const unlockWithPin = useAuthStore((s) => s.unlockWithPin);
  const unlockWithBiometrics = useAuthStore((s) => s.unlockWithBiometrics);
  const beginServerSessionValidation = useAuthStore((s) => s.beginServerSessionValidation);
  const forgotLocalPin = useAuthStore((s) => s.forgotLocalPin);
  const isBiometricsAvailable = useAuthStore((s) => s.isBiometricsAvailable);

  // Reconcile the remembered server session as soon as the local gate mounts.
  // PIN verification never waits on this request; it only awaits the same
  // single-flight promise if the user finishes entering the PIN first.
  useEffect(() => {
    // Warm the verifier and device-bound secret while the unlock surface is
    // appearing.  The sixth digit can then be verified locally without a
    // SecureStore read or network dependency.
    void preloadLocalUnlockMaterial();
    void beginServerSessionValidation();
  }, [beginServerSessionValidation]);

  // Automatically prompt Face ID / Biometrics on initial render if available
  useEffect(() => {
    let mounted = true;
    const triggerBio = async () => {
      if (isBiometricsAvailable) {
        const success = await unlockWithBiometrics();
        if (!success && mounted) {
          // Fall back silently to PIN entry
        }
      }
    };
    triggerBio();
    return () => {
      mounted = false;
    };
  }, [isBiometricsAvailable, unlockWithBiometrics]);

  // Handle digit press
  const handleDigitPress = async (digit: string) => {
    if (verifyingRef.current || pinDigitsRef.current.length >= 6) return;

    setErrorMessage(null);
    // Keep a synchronous mirror so six rapid keypad taps cannot all observe
    // the same pre-render state and lose the completion callback.
    const newDigits = [...pinDigitsRef.current, digit];
    pinDigitsRef.current = newDigits;
    setPinDigits(newDigits);

    if (newDigits.length === 6) {
      const fullPin = newDigits.join('');
      const trace = startDevTrace('unlock.ui');
      trace.mark('sixth-digit');
      verifyingRef.current = true;
      setIsVerifying(true);
      try {
        const success = await unlockWithPin(fullPin);
        trace.mark('store-result');
        if (!success) {
          Vibration.vibrate(200);
          pinDigitsRef.current = [];
          setPinDigits([]);
          setErrorMessage('PIN not accepted');
          setToast({ id: Date.now(), message: 'PIN not accepted' });
          trace.finish('failure');
        } else {
          trace.mark('navigation-unlocked');
          trace.finish('success');
        }
      } finally {
        verifyingRef.current = false;
        setIsVerifying(false);
      }
    }
  };

  // Handle backspace press
  const handleBackspace = () => {
    if (!verifyingRef.current && pinDigitsRef.current.length > 0) {
      setErrorMessage(null);
      const next = pinDigitsRef.current.slice(0, -1);
      pinDigitsRef.current = next;
      setPinDigits(next);
    }
  };

  const handleForgotPin = () => {
    Alert.alert(
      'Reset Session',
      'Forgot your local PIN? This will reset your local session and require account activation again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            forgotLocalPin();
          },
        },
      ]
    );
  };

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: Math.max(insets.top + 20, 40),
          paddingBottom: Math.max(insets.bottom + 16, 24),
        },
      ]}
    >
      {/* Top Logo Mark */}
      <View style={styles.logoContainer}>
        <CasahostBrandLogo size="lg" />
      </View>

      {/* Welcome Headings */}
      <Text style={styles.title}>Welcome back!</Text>
      <Text style={styles.subtitle}>Please unlock your account</Text>

      {/* Only show Face ID when this build reports a real enrolled biometric. */}
      {isBiometricsAvailable ? (
        <>
          <View style={styles.biometricSection}>
            <TouchableOpacity
              style={styles.biometricCard}
              onPress={() => void unlockWithBiometrics()}
              disabled={isVerifying}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Unlock with Face ID"
            >
              <ScanFace size={44} color="#17191D" strokeWidth={1.4} />
            </TouchableOpacity>
            <Text style={styles.biometricLabel}>Face ID</Text>
          </View>

          <View style={styles.dividerContainer}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>
        </>
      ) : null}

      {/* PIN Section */}
      <View style={styles.pinSection}>
        <Text style={styles.pinLabel}>Enter PIN</Text>

        {/* 6 Circular PIN Dots */}
        <View style={styles.dotsContainer}>
          {[0, 1, 2, 3, 4, 5].map((index) => {
            const isFilled = index < pinDigits.length;
            return (
              <View
                key={index}
                style={[
                  styles.dot,
                  isFilled && styles.dotFilled,
                  errorMessage ? styles.dotError : null,
                ]}
              />
            );
          })}
        </View>

        {errorMessage && !toast ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
      </View>

      {/* Numeric Keypad for direct PIN entry */}
      <View style={styles.keypad}>
        {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', 'del']].map(
          (row, rIdx) => (
            <View key={rIdx} style={styles.keypadRow}>
              {row.map((item, cIdx) => {
                if (item === '') {
                  return <View key={cIdx} style={styles.keypadKeyPlaceholder} />;
                }
                if (item === 'del') {
                  return (
                    <TouchableOpacity
                      key={cIdx}
                      style={styles.keypadKey}
                      onPress={handleBackspace}
                      activeOpacity={0.6}
                      accessibilityRole="button"
                      accessibilityLabel="Delete digit"
                    >
                      <Delete size={22} color="#17191D" />
                    </TouchableOpacity>
                  );
                }
                return (
                  <TouchableOpacity
                    key={cIdx}
                    style={styles.keypadKey}
                    onPress={() => void handleDigitPress(item)}
                    disabled={isVerifying}
                    activeOpacity={0.6}
                    accessibilityRole="button"
                    accessibilityLabel={`Digit ${item}`}
                  >
                    <Text style={styles.keypadKeyText}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )
        )}
      </View>

      {/* Forgot PIN Action */}
      <TouchableOpacity
        style={styles.forgotButton}
        onPress={handleForgotPin}
        activeOpacity={0.7}
        accessibilityRole="button"
      >
        <Text style={styles.forgotText}>Forgot PIN?</Text>
      </TouchableOpacity>

      {toast ? (
        <CasaFloatingToast
          key={toast.id}
          testID="unlock-toast"
          message={toast.message}
          variant="error"
          onDismiss={() => setToast(null)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  logoContainer: {
    width: 140,
    height: 65,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#17191D',
    letterSpacing: -0.4,
    marginBottom: 4,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: '#717784',
    textAlign: 'center',
    marginBottom: 20,
  },
  biometricSection: {
    alignItems: 'center',
    marginBottom: 16,
  },
  biometricCard: {
    width: 90,
    height: 90,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
    marginBottom: 8,
  },
  biometricLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#17191D',
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 220,
    marginVertical: 14,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E6E8EC',
  },
  dividerText: {
    marginHorizontal: 12,
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '500',
  },
  pinSection: {
    alignItems: 'center',
    marginBottom: 12,
  },
  pinLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#17191D',
    marginBottom: 12,
  },
  dotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#D1D5DB',
    marginHorizontal: 8,
  },
  dotFilled: {
    backgroundColor: '#17191D',
  },
  dotError: {
    backgroundColor: '#EF4444',
  },
  errorText: {
    fontSize: 12,
    color: '#EF4444',
    marginTop: 8,
    fontWeight: '500',
  },
  keypad: {
    width: '100%',
    maxWidth: 260,
    marginTop: 4,
    marginBottom: 8,
  },
  keypadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  keypadKey: {
    width: 68,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#F8F9FA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  keypadKeyPlaceholder: {
    width: 68,
    height: 48,
  },
  keypadKeyText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#17191D',
  },
  forgotButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  forgotText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#FF5A0A',
  },
});
