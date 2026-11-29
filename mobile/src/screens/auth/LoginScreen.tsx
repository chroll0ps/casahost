import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ArrowLeft, LockKeyhole, Mail, ShieldCheck } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../auth/auth-store';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

/** Normal Owner Mobile sign-in. Activation and Web Login PINs are separate flows. */
export const LoginScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const loginWithPersonalPin = useAuthStore((state) => state.loginWithPersonalPin);
  const storeError = useAuthStore((state) => state.error);
  const rememberedEmail = useAuthStore((state) => state.rememberedEmail);
  const [email, setEmail] = useState('');
  const [emailEdited, setEmailEdited] = useState(false);
  const [pin, setPin] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // The store may hydrate the remembered account after this screen mounts.
  // Derive the displayed value until the owner edits the field, avoiding a
  // render-time state-sync effect and preserving an intentional clear.
  const effectiveEmail = emailEdited ? email : (email || rememberedEmail || '');

  const errorMessage = useMemo(() => localError ?? storeError, [localError, storeError]);

  const submit = async () => {
    setLocalError(null);
    if (!effectiveEmail.trim()) {
      setLocalError('Please enter your email address.');
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      setLocalError('Please enter your 6-digit PIN.');
      return;
    }
    setIsLoading(true);
    try {
      await loginWithPersonalPin(effectiveEmail, pin);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Couldn’t sign in. Please try again.';
      setLocalError(message.includes('Invalid') ? 'The email or PIN is not correct.' : message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 28 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          onPress={() => navigation.navigate('Activation')}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Activate this device"
        >
          <ArrowLeft size={18} color="#4E5965" />
          <Text style={styles.backText}>Activate this device</Text>
        </TouchableOpacity>

        <View style={styles.brandMark}><ShieldCheck size={28} color="#FF5A0A" strokeWidth={1.8} /></View>
        <Text style={styles.eyebrow}>CASAHOST OWNER</Text>
        <Text style={styles.title}>Welcome back</Text>
        <Text style={styles.subtitle}>Sign in with your personal PIN to continue.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Email address</Text>
          <View style={styles.inputShell}>
            <Mail size={19} color="#84909C" />
            <TextInput
              style={styles.input}
              value={effectiveEmail}
              onChangeText={(value) => { setEmailEdited(true); setEmail(value); setLocalError(null); }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="you@example.com"
              placeholderTextColor="#A9B0B8"
              textContentType="emailAddress"
              accessibilityLabel="Email address"
            />
          </View>

          <Text style={[styles.label, styles.pinLabel]}>Personal 6-digit PIN</Text>
          <View style={styles.inputShell}>
            <LockKeyhole size={19} color="#84909C" />
            <TextInput
              style={styles.input}
              value={pin}
              onChangeText={(value) => { setPin(value.replace(/[^0-9]/g, '').slice(0, 6)); setLocalError(null); }}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              placeholder="••••••"
              placeholderTextColor="#A9B0B8"
              textContentType="password"
              accessibilityLabel="Personal PIN"
            />
          </View>

          {errorMessage ? <Text style={styles.error} accessibilityRole="alert">{errorMessage}</Text> : null}

          <TouchableOpacity
            style={[styles.primaryButton, isLoading && styles.disabledButton]}
            onPress={() => void submit()}
            disabled={isLoading}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="Sign in"
          >
            {isLoading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Sign in</Text>}
          </TouchableOpacity>
        </View>

        <Text style={styles.footer}>Your activation PIN is one-time only and cannot be used to sign in.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F8FA' },
  content: { flexGrow: 1, paddingHorizontal: 22, justifyContent: 'center' },
  backButton: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 8, marginBottom: 34 },
  backText: { color: '#4E5965', fontSize: 13, fontWeight: '600' },
  brandMark: { width: 56, height: 56, borderRadius: 19, backgroundColor: '#FFF0E8', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  eyebrow: { color: '#FF5A0A', fontSize: 11, fontWeight: '800', letterSpacing: 1.8 },
  title: { color: '#17191D', fontSize: 34, lineHeight: 41, fontWeight: '800', marginTop: 8 },
  subtitle: { color: '#717784', fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 28 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 20, borderWidth: 1, borderColor: '#ECEFF2', shadowColor: '#17202A', shadowOpacity: 0.06, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  label: { color: '#343B44', fontSize: 12, fontWeight: '700', marginBottom: 8 },
  pinLabel: { marginTop: 18 },
  inputShell: { height: 54, borderRadius: 15, borderWidth: 1, borderColor: '#E2E6EA', backgroundColor: '#FBFCFD', paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, color: '#17191D', fontSize: 16, paddingVertical: 0 },
  error: { color: '#B42318', fontSize: 13, lineHeight: 18, marginTop: 12 },
  primaryButton: { height: 54, borderRadius: 16, backgroundColor: '#FF5A0A', alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  disabledButton: { opacity: 0.65 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  footer: { color: '#9299A3', fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 20, paddingHorizontal: 18 },
});
