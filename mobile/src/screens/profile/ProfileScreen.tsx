import React, { useCallback, useMemo, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  Bell,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Home,
  LogOut,
  Settings2,
  ShieldCheck,
  UserRound,
} from 'lucide-react-native';
import { CasaBottomNavigation, CasaButton, CasaErrorState, CasaModal, CasaSkeleton, CasaToast, colors, radii, shadows, typography } from '../../design-system';
import { CasaScreenHeader } from '../../components/navigation/CasaScreenHeader';
import { useOwnerProfile, useUpdateOwnerProfile } from '../../hooks/useOwnerProfile';
import { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { OwnerProfile, OwnerProfileUpdate } from '../../profile/types';
import { useAuthStore } from '../../auth/auth-store';

type RootNavigation = NativeStackNavigationProp<RootStackParamList>;

const roleLabel = (role?: string | null): string => {
  if (role === 'VIP_OWNER') return 'VIP Owner';
  if (role === 'OWNER') return 'Owner';
  return 'Owner';
};

const initialsFor = (profile: OwnerProfile): string => {
  const source = profile.displayName || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || profile.email;
  return source.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'O';
};

const hasUsablePhoto = (profile: OwnerProfile): boolean => typeof profile.photoUrl === 'string' && profile.photoUrl.trim().length > 0;

function ProfileSkeleton() {
  return (
    <View testID="profile-loading" accessibilityLabel="Loading profile">
      <View style={styles.profileCard}>
        <CasaSkeleton width={92} circle />
        <View style={styles.skeletonCopy}>
          <CasaSkeleton width="78%" height={20} />
          <CasaSkeleton width="92%" height={14} style={styles.skeletonLine} />
          <CasaSkeleton width={96} height={28} style={styles.skeletonLine} />
        </View>
      </View>
      <View style={styles.menuCard}>
        {[1, 2, 3, 4].map((item) => <View style={styles.menuRow} key={item}><CasaSkeleton width={48} height={48} borderRadius={16} /><View style={styles.skeletonCopy}><CasaSkeleton width="48%" height={15} /><CasaSkeleton width="74%" height={12} style={styles.skeletonLine} /></View></View>)}
      </View>
    </View>
  );
}

function ProfileMenuRow({
  icon: Icon,
  title,
  subtitle,
  onPress,
  destructive = false,
  testID,
}: {
  icon: React.ComponentType<{ color?: string; size?: number; strokeWidth?: number }>;
  title: string;
  subtitle: string;
  onPress?: () => void;
  destructive?: boolean;
  testID?: string;
}) {
  const content = (
    <>
      <View style={[styles.menuIcon, destructive && styles.menuIconDanger]}><Icon size={21} color={destructive ? colors.danger : colors.primary} strokeWidth={1.8} /></View>
      <View style={styles.menuCopy}><Text style={[styles.menuTitle, destructive && { color: colors.danger }]}>{title}</Text><Text style={styles.menuSubtitle}>{subtitle}</Text></View>
      {onPress ? <ChevronRight size={19} color={colors.textSecondary} strokeWidth={1.8} /> : null}
    </>
  );
  if (!onPress) return <View testID={testID} style={styles.menuRow}>{content}</View>;
  return <TouchableOpacity testID={testID} style={styles.menuRow} onPress={onPress} activeOpacity={0.72} accessibilityRole="button" accessibilityLabel={title}>{content}</TouchableOpacity>;
}

function ProfileEditModal({
  profile,
  visible,
  loading,
  onCancel,
  onSave,
}: {
  profile: OwnerProfile;
  visible: boolean;
  loading: boolean;
  onCancel: () => void;
  onSave: (update: OwnerProfileUpdate) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<OwnerProfileUpdate>(() => ({
    firstName: profile.firstName ?? '',
    lastName: profile.lastName ?? '',
    phone: profile.phone ?? '',
    language: profile.language ?? undefined,
  }));
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const firstName = (draft.firstName ?? '').trim();
    const lastName = (draft.lastName ?? '').trim();
    if (!firstName || !lastName) {
      setError('Please enter your first and last name.');
      return;
    }
    if (draft.phone && !/^[+()\-\s\d]{7,40}$/.test(draft.phone.trim())) {
      setError('Please enter a valid phone number.');
      return;
    }
    const language = draft.language?.trim();
    if (language && !/^[A-Za-z]{2,10}([_-][A-Za-z]{2,10})?$/.test(language)) {
      setError('Please enter a valid language.');
      return;
    }
    setError(null);
    const saved = await onSave({ firstName, lastName, phone: (draft.phone ?? '').trim(), language });
    if (!saved) setError('Couldn’t update your profile. Please try again.');
  };

  return (
    <CasaModal visible={visible} onClose={onCancel} title="Personal Information">
      <Text style={styles.formIntro}>Keep your account details up to date.</Text>
      <Text style={styles.inputLabel}>First name</Text>
      <TextInput value={draft.firstName ?? ''} onChangeText={(value) => setDraft((current) => ({ ...current, firstName: value }))} style={styles.input} autoCapitalize="words" />
      <Text style={styles.inputLabel}>Last name</Text>
      <TextInput value={draft.lastName ?? ''} onChangeText={(value) => setDraft((current) => ({ ...current, lastName: value }))} style={styles.input} autoCapitalize="words" />
      <Text style={styles.inputLabel}>Phone</Text>
      <TextInput value={draft.phone ?? ''} onChangeText={(value) => setDraft((current) => ({ ...current, phone: value }))} style={styles.input} keyboardType="phone-pad" placeholder="Not added" placeholderTextColor={colors.textMuted} />
      <Text style={styles.inputLabel}>Language</Text>
      <TextInput value={draft.language ?? ''} onChangeText={(value) => setDraft((current) => ({ ...current, language: value }))} style={styles.input} autoCapitalize="none" autoCorrect={false} placeholder="Choose a language" placeholderTextColor={colors.textMuted} />
      <Text style={styles.inputLabel}>Email</Text>
      <View style={styles.readOnlyInput}><Text style={styles.readOnlyText}>{profile.email}</Text><Text style={styles.readOnlyHint}>Account email</Text></View>
      {error ? <Text style={styles.formError}>{error}</Text> : null}
      <View style={styles.formActions}><CasaButton label="Cancel" variant="outline" onPress={onCancel} disabled={loading} style={styles.formButton} /><CasaButton testID="profile-save" label="Save changes" onPress={() => void submit()} loading={loading} style={styles.formButton} /></View>
    </CasaModal>
  );
}

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<RootNavigation>();
  const profileQuery = useOwnerProfile();
  const updateProfile = useUpdateOwnerProfile();
  const refetchProfile = profileQuery.refetch;
  const logout = useAuthStore((state) => state.logout);
  const [editing, setEditing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  useFocusEffect(useCallback(() => {
    if (profileQuery.isStale && !profileQuery.isFetching) void refetchProfile();
  }, [profileQuery.isFetching, profileQuery.isStale, refetchProfile]));

  const profile = profileQuery.data;
  const initials = useMemo(() => profile ? initialsFor(profile) : '', [profile]);
  const refresh = async () => {
    setRefreshing(true);
    try { await profileQuery.refetch(); } finally { setRefreshing(false); }
  };
  const saveProfile = async (update: OwnerProfileUpdate): Promise<boolean> => {
    try {
      await updateProfile.mutateAsync(update);
      setEditing(false);
      setFeedback({ variant: 'success', title: 'Profile updated', message: 'Your personal details are up to date.' });
      return true;
    } catch {
      return false;
    }
  };
  const signOut = async () => {
    try {
      await logout();
    } catch {
      setFeedback({ variant: 'error', title: 'Couldn’t sign out', message: 'Please try again.' });
    }
  };

  return (
    <View style={styles.screen}>
      <CasaScreenHeader title="Owner Profile" right={<TouchableOpacity testID="profile-settings" style={styles.headerButton} onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Edit profile"><Settings2 size={20} color={colors.textPrimary} strokeWidth={1.8} /></TouchableOpacity>} onBack={() => navigation.goBack()} />
      <ScrollView
        testID="profile-screen"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} colors={[colors.primary]} />}
      >
        {feedback ? <CasaToast variant={feedback.variant} title={feedback.title} message={feedback.message} style={styles.feedback} /> : null}
        {profileQuery.isPending ? <ProfileSkeleton /> : profileQuery.isError ? <CasaErrorState title="Your profile couldn’t be loaded." message="Please try again in a moment." retryLabel="Try Again" onRetry={() => void profileQuery.refetch()} /> : profile ? (
          <>
            <View testID="profile-summary" style={styles.profileCard}>
              {hasUsablePhoto(profile) ? <Image source={{ uri: profile.photoUrl! }} style={styles.avatar} accessibilityLabel="Profile photo" /> : <View style={styles.avatarFallback} accessibilityLabel="Profile initials"><Text style={styles.initials}>{initials}</Text></View>}
              <View style={styles.profileCopy}>
                <Text style={styles.profileName} numberOfLines={2}>{profile.displayName || [profile.firstName, profile.lastName].filter(Boolean).join(' ')}</Text>
                <Text style={styles.profileEmail} numberOfLines={1}>{profile.email}</Text>
                <View style={styles.roleChip}><UserRound size={15} color={colors.primary} strokeWidth={1.8} /><Text style={styles.roleText}>{roleLabel(profile.role)}</Text></View>
              </View>
            </View>
            <View style={styles.menuCard}>
              <ProfileMenuRow testID="profile-personal-information" icon={UserRound} title="Personal Information" subtitle="Update your personal details" onPress={() => setEditing(true)} />
              <ProfileMenuRow icon={Home} title="My Properties" subtitle="Manage your properties and rooms" onPress={() => navigation.navigate('MyProperties')} />
              <ProfileMenuRow icon={Bell} title="Notifications" subtitle="Your notification preferences" />
              <ProfileMenuRow testID="profile-security-sessions" icon={ShieldCheck} title="Security & Sessions" subtitle="Review where you’re signed in" onPress={() => navigation.navigate('SecuritySessions')} />
              <ProfileMenuRow icon={CreditCard} title="Payment & Subscription" subtitle="Manage your plan and billing" />
              <ProfileMenuRow icon={CircleHelp} title="Help & Support" subtitle="Get help when you need it" />
              <ProfileMenuRow testID="profile-logout" icon={LogOut} title="Log Out" subtitle="Sign out from your account" onPress={() => void signOut()} destructive />
            </View>
          </>
        ) : null}
      </ScrollView>
      <CasaBottomNavigation activeKey="Profile" onSelect={(key) => navigation.navigate('Main', { screen: key as keyof MainTabParamList })} />
      {profile && editing ? <ProfileEditModal profile={profile} visible loading={updateProfile.isPending} onCancel={() => setEditing(false)} onSave={saveProfile} /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F7F8' },
  content: { paddingHorizontal: 20, paddingBottom: 128, paddingTop: 4 },
  headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.border, ...shadows.card },
  feedback: { marginBottom: 10 },
  profileCard: { minHeight: 176, padding: 20, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.96)', borderWidth: 1, borderColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 18, marginBottom: 18, ...shadows.card },
  avatar: { width: 94, height: 94, borderRadius: 47, backgroundColor: colors.surfaceSubtle },
  avatarFallback: { width: 94, height: 94, borderRadius: 47, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#FFE0CF' },
  initials: { ...typography.display, fontSize: 30, lineHeight: 36, color: colors.primary },
  profileCopy: { flex: 1, minWidth: 0 },
  profileName: { ...typography.screenHeading, fontSize: 22, lineHeight: 27, color: colors.textPrimary },
  profileEmail: { ...typography.body, color: colors.textSecondary, marginTop: 5 },
  roleChip: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primarySoft, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 6, marginTop: 12 },
  roleText: { ...typography.chip, color: colors.primary },
  menuCard: { backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 22, borderWidth: 1, borderColor: '#FFFFFF', overflow: 'hidden', ...shadows.card },
  menuRow: { minHeight: 78, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  menuIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  menuIconDanger: { backgroundColor: colors.dangerSoft },
  menuCopy: { flex: 1, minWidth: 0 },
  menuTitle: { ...typography.cardHeading, fontSize: 15, lineHeight: 20, color: colors.textPrimary },
  menuSubtitle: { ...typography.secondary, color: colors.textSecondary, marginTop: 2 },
  skeletonCopy: { flex: 1, gap: 3 },
  skeletonLine: { marginTop: 8 },
  formIntro: { ...typography.secondary, color: colors.textSecondary, marginBottom: 16 },
  inputLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: 5 },
  input: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, color: colors.textPrimary, ...typography.body, marginBottom: 13 },
  readOnlyInput: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: colors.borderLight, backgroundColor: colors.surfaceSubtle, paddingHorizontal: 12, justifyContent: 'center', marginBottom: 13 },
  readOnlyText: { ...typography.body, color: colors.textPrimary },
  readOnlyHint: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
  formError: { ...typography.secondary, color: colors.dangerText, marginBottom: 10 },
  formActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  formButton: { flex: 1 },
});

export { roleLabel, initialsFor };
