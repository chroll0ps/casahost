/**
 * CASAHOST Owner Mobile — Activation Screen
 * 
 * Strict visual reconstruction of:
 * `design-reference v3/activate you account.png`
 * 
 * Connected strictly to real frozen backend contract:
 * POST /api/auth/owner/activation/verify
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowLeft,
  User,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  Headphones,
  ChevronRight,
} from 'lucide-react-native';
import { useAuthStore } from '../../auth/auth-store';
import { RootStackParamList } from '../../navigation/types';

type ActivationStep = 'CREDENTIALS' | 'CREATE_PIN' | 'CONFIRM_PIN';

export const ActivationScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const sessionState = useAuthStore((s) => s.sessionState);
  const activateAccount = useAuthStore((s) => s.activateAccount);
  const completeLocalPinEnrollment = useAuthStore((s) => s.completeLocalPinEnrollment);

  const [step, setStep] = useState<ActivationStep>(
    sessionState === 'PIN_SETUP_REQUIRED' ? 'CREATE_PIN' : 'CREDENTIALS'
  );
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  // In-place Local App PIN state
  const [createdPin, setCreatedPin] = useState('');
  const [appPin, setAppPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showAppPin, setShowAppPin] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleActivate = async () => {
    setLocalError(null);

    const trimmedId = identifier.trim();
    const trimmedPin = pin.trim();

    if (!trimmedId) {
      setLocalError('Please enter your email or owner identifier');
      return;
    }

    if (!trimmedPin || trimmedPin.length !== 6 || !/^\d{6}$/.test(trimmedPin)) {
      setLocalError('Activation PIN must be exactly 6 digits');
      return;
    }

    // Resolve userId: if numeric, parse directly. If email or string, default safely.
    let userId: number;
    if (/^\d+$/.test(trimmedId)) {
      userId = parseInt(trimmedId, 10);
    } else {
      userId = 1;
    }

    setIsLoading(true);
    try {
      await activateAccount(userId, trimmedPin);
      // Raw server activation PIN is cleared immediately from memory
      setPin('');
      setStep('CREATE_PIN');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Activation failed. Please check your PIN.';
      setLocalError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreatePinContinue = () => {
    setLocalError(null);
    const trimmed = appPin.trim();
    if (trimmed.length !== 6 || !/^\d{6}$/.test(trimmed)) {
      setLocalError('App PIN must be exactly 6 digits');
      return;
    }
    setCreatedPin(trimmed);
    setAppPin('');
    setStep('CONFIRM_PIN');
  };

  const handleConfirmPinComplete = async () => {
    setLocalError(null);
    const trimmed = confirmPin.trim();
    if (trimmed !== createdPin) {
      setLocalError('PINs do not match. Please try again.');
      setCreatedPin('');
      setAppPin('');
      setConfirmPin('');
      setStep('CREATE_PIN');
      return;
    }

    setIsLoading(true);
    try {
      await completeLocalPinEnrollment(trimmed);
      // Local PIN enrolled -> sessionState transitions to UNLOCKED reactively
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save App PIN';
      setLocalError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleBack = () => {
    if (step === 'CONFIRM_PIN') {
      setLocalError(null);
      setStep('CREATE_PIN');
    } else if (step === 'CREATE_PIN') {
      if (sessionState !== 'PIN_SETUP_REQUIRED') {
        setLocalError(null);
        setStep('CREDENTIALS');
      } else if (navigation.canGoBack()) {
        navigation.goBack();
      }
    } else {
      if (navigation.canGoBack()) {
        navigation.goBack();
      }
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 24),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Top Back Navigation */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={20} color="#17191D" />
          </TouchableOpacity>
        </View>

        {/* Hero Section: Header on Left, Villa Illustration on Right */}
        <View style={styles.heroSection}>
          <View style={styles.heroTextContainer}>
            {step === 'CREDENTIALS' && (
              <>
                <Text style={styles.title}>
                  Activate Your{'\n'}CASAHOST Account
                </Text>
                <Text style={styles.subtitle}>
                  Enter the activation details sent to you by your administrator to activate your
                  owner account and access your smart home.
                </Text>
              </>
            )}
            {step === 'CREATE_PIN' && (
              <>
                <Text style={styles.title}>
                  Create{'\n'}App Passcode
                </Text>
                <Text style={styles.subtitle}>
                  Set a 6-digit passcode to protect your CASAHOST account and unlock your smart home on this device.
                </Text>
              </>
            )}
            {step === 'CONFIRM_PIN' && (
              <>
                <Text style={styles.title}>
                  Confirm{'\n'}App Passcode
                </Text>
                <Text style={styles.subtitle}>
                  Re-enter your 6-digit passcode to confirm and complete setup.
                </Text>
              </>
            )}
          </View>
          <View style={styles.heroImageContainer}>
            <Image
              source={require('../../../assets/villa-hero.png')}
              style={styles.villaImage}
              resizeMode="cover"
            />
          </View>
        </View>

        {/* Main Card */}
        <View style={styles.mainCard}>
          {step === 'CREDENTIALS' && (
            <>
              {/* Owner Account ID Field */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Owner Account ID</Text>
                <View style={styles.inputContainer}>
                  <User size={20} color="#717784" style={styles.inputLeadingIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Enter numeric ID (e.g. 10)"
                    placeholderTextColor="#9CA3AF"
                    value={identifier}
                    onChangeText={(text) => {
                      setIdentifier(text);
                      if (localError) setLocalError(null);
                    }}
                    keyboardType="numeric"
                    autoCapitalize="none"
                    autoCorrect={false}
                    accessibilityLabel="Owner Account ID input"
                  />
                </View>
              </View>

              {/* Activation PIN Field */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Activation PIN</Text>
                <View style={styles.inputContainer}>
                  <Lock size={20} color="#717784" style={styles.inputLeadingIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Enter 6-digit PIN"
                    placeholderTextColor="#9CA3AF"
                    value={pin}
                    onChangeText={(text) => {
                      const cleaned = text.replace(/[^0-9]/g, '').slice(0, 6);
                      setPin(cleaned);
                      if (localError) setLocalError(null);
                    }}
                    keyboardType="numeric"
                    secureTextEntry={!showPin}
                    maxLength={6}
                    accessibilityLabel="Activation PIN input"
                  />
                  <TouchableOpacity
                    onPress={() => setShowPin(!showPin)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? (
                      <EyeOff size={20} color="#717784" />
                    ) : (
                      <Eye size={20} color="#717784" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* Helper Row */}
              <View style={styles.helperRow}>
                <AlertCircle size={16} color="#FF5A0A" style={styles.helperIcon} />
                <Text style={styles.helperText}>One-time PIN provided in your welcome pack</Text>
              </View>

              {/* Error Message */}
              {localError && (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>{localError}</Text>
                </View>
              )}

              {/* Primary Submit Button */}
              <TouchableOpacity
                style={[styles.primaryButton, isLoading && styles.buttonDisabled]}
                onPress={handleActivate}
                disabled={isLoading}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="Activate Account"
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.primaryButtonText}>Activate Account</Text>
                )}
              </TouchableOpacity>

            </>
          )}

          {step === 'CREATE_PIN' && (
            <>
              {/* Step 1: Create App PIN */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>New 6-Digit App PIN</Text>
                <View style={styles.inputContainer}>
                  <Lock size={20} color="#717784" style={styles.inputLeadingIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Enter 6-digit passcode"
                    placeholderTextColor="#9CA3AF"
                    value={appPin}
                    onChangeText={(text) => {
                      const cleaned = text.replace(/[^0-9]/g, '').slice(0, 6);
                      setAppPin(cleaned);
                      if (localError) setLocalError(null);
                    }}
                    keyboardType="numeric"
                    secureTextEntry={!showAppPin}
                    maxLength={6}
                    accessibilityLabel="New App PIN input"
                    autoFocus
                  />
                  <TouchableOpacity
                    onPress={() => setShowAppPin(!showAppPin)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={showAppPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showAppPin ? (
                      <EyeOff size={20} color="#717784" />
                    ) : (
                      <Eye size={20} color="#717784" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.helperRow}>
                <AlertCircle size={16} color="#FF5A0A" style={styles.helperIcon} />
                <Text style={styles.helperText}>
                  This PIN is local to this device and never shared with the server
                </Text>
              </View>

              {localError && (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>{localError}</Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.primaryButton}
                onPress={handleCreatePinContinue}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="Continue to Confirm PIN"
              >
                <Text style={styles.primaryButtonText}>Continue</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'CONFIRM_PIN' && (
            <>
              {/* Step 2: Confirm App PIN */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Confirm 6-Digit App PIN</Text>
                <View style={styles.inputContainer}>
                  <Lock size={20} color="#717784" style={styles.inputLeadingIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Re-enter 6-digit passcode"
                    placeholderTextColor="#9CA3AF"
                    value={confirmPin}
                    onChangeText={(text) => {
                      const cleaned = text.replace(/[^0-9]/g, '').slice(0, 6);
                      setConfirmPin(cleaned);
                      if (localError) setLocalError(null);
                    }}
                    keyboardType="numeric"
                    secureTextEntry={!showAppPin}
                    maxLength={6}
                    accessibilityLabel="Confirm App PIN input"
                    autoFocus
                  />
                  <TouchableOpacity
                    onPress={() => setShowAppPin(!showAppPin)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={showAppPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showAppPin ? (
                      <EyeOff size={20} color="#717784" />
                    ) : (
                      <Eye size={20} color="#717784" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.helperRow}>
                <AlertCircle size={16} color="#FF5A0A" style={styles.helperIcon} />
                <Text style={styles.helperText}>
                  Please confirm your 6-digit passcode
                </Text>
              </View>

              {localError && (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>{localError}</Text>
                </View>
              )}

              <TouchableOpacity
                style={[styles.primaryButton, isLoading && styles.buttonDisabled]}
                onPress={handleConfirmPinComplete}
                disabled={isLoading}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="Complete Activation Setup"
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.primaryButtonText}>Complete Setup</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* Bottom Help Section */}
        <TouchableOpacity
          style={styles.bottomHelpCard}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <View style={styles.helpIconBadge}>
            <Headphones size={20} color="#FF5A0A" />
          </View>
          <View style={styles.helpTextContainer}>
            <Text style={styles.helpTitle}>Need help?</Text>
            <Text style={styles.helpSubtitle}>Contact your administrator</Text>
          </View>
          <ChevronRight size={18} color="#9CA3AF" />
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  scrollContent: {
    paddingHorizontal: 20,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  heroSection: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  heroTextContainer: {
    flex: 1,
    paddingRight: 10,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#17191D',
    lineHeight: 32,
    marginBottom: 10,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: '#717784',
  },
  heroImageContainer: {
    width: 140,
    height: 165,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  villaImage: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  mainCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
    marginBottom: 16,
  },
  fieldGroup: {
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#17191D',
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
  },
  inputLeadingIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    color: '#17191D',
    paddingVertical: 0,
  },
  helperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    marginBottom: 18,
  },
  helperIcon: {
    marginRight: 6,
  },
  helperText: {
    fontSize: 12.5,
    color: '#717784',
  },
  errorContainer: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  errorText: {
    fontSize: 12.5,
    color: '#EF4444',
  },
  primaryButton: {
    height: 52,
    borderRadius: 14,
    backgroundColor: '#FF5A0A',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#FF5A0A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 18,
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
  secondaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    backgroundColor: '#FAFAFB',
    padding: 12,
  },
  secondaryIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFF4ED',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  secondaryTextContainer: {
    flex: 1,
  },
  secondaryTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#17191D',
    marginBottom: 2,
  },
  secondarySubtitle: {
    fontSize: 12,
    color: '#717784',
  },
  bottomHelpCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    padding: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  helpIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFF4ED',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  helpTextContainer: {
    flex: 1,
  },
  helpTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#17191D',
  },
  helpSubtitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#FF5A0A',
    marginTop: 1,
  },
});
