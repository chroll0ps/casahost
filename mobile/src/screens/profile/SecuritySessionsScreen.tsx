import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import {
  ChevronRight,
  EllipsisVertical,
  Laptop,
  LogOut,
  Monitor,
  QrCode,
  KeyRound,
  ShieldCheck,
  Smartphone,
  UserRound,
} from 'lucide-react-native';
import { CasaBottomNavigation, CasaConfirmationSheet, CasaErrorState, CasaSkeleton, CasaToast, colors, radii, shadows, typography } from '../../design-system';
import { CasaScreenHeader } from '../../components/navigation/CasaScreenHeader';
import { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { useOwnerSecuritySessions, useRevokeOtherSecuritySessions, useRevokeSecuritySession } from '../../hooks/useSecuritySessions';
import { OwnerSecuritySession } from '../../types/security-session';

type Props = NativeStackScreenProps<RootStackParamList, 'SecuritySessions'>;

const dateFormatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function humanDevice(session: OwnerSecuritySession): string {
  const platform = (session.platform ?? '').toUpperCase();
  const clientType = (session.clientType ?? '').toUpperCase();
  switch (platform) {
    case 'IOS': return clientType === 'WEB' ? 'Web on iOS' : 'iPhone';
    case 'ANDROID': return clientType === 'WEB' ? 'Web on Android' : 'Android device';
    case 'WINDOWS': return clientType === 'WEB' ? 'Web on Windows' : 'Windows PC';
    case 'MACOS': return clientType === 'WEB' ? 'Web on Mac' : 'Mac';
    case 'LINUX': return clientType === 'WEB' ? 'Web on Linux' : 'Linux computer';
    default:
      return (session.clientType ?? '').toUpperCase() === 'WEB' ? 'Web device' : 'Mobile device';
  }
}

function DeviceGlyph({ session }: { session: OwnerSecuritySession }) {
  const platform = (session.platform ?? '').toUpperCase();
  if (platform === 'IOS' || platform === 'ANDROID') return <Smartphone size={22} color="#35404A" strokeWidth={1.7} />;
  if (platform === 'WINDOWS' || platform === 'MACOS' || platform === 'LINUX') return <Laptop size={22} color="#35404A" strokeWidth={1.7} />;
  return <Monitor size={22} color="#35404A" strokeWidth={1.7} />;
}

function timeLabel(session: OwnerSecuritySession): string {
  if (session.currentSession) return 'Currently active';
  const source = session.lastSeenAt ?? session.createdAt;
  if (!source) return 'Activity unavailable';
  const date = new Date(source);
  if (Number.isNaN(date.getTime())) return 'Activity unavailable';
  return `Last active ${dateFormatter.format(date)}`;
}

function SessionRow({ session, onRevoke }: { session: OwnerSecuritySession; onRevoke: () => void }) {
  const label = humanDevice(session);
  return (
    <View testID={session.currentSession ? 'current-session-row' : 'other-session-row'} style={styles.sessionRow} accessible accessibilityLabel={`${label}, ${session.currentSession ? 'This device' : timeLabel(session)}`}>
      <View style={[styles.deviceIcon, session.currentSession ? styles.currentDeviceIcon : styles.otherDeviceIcon]}><DeviceGlyph session={session} /></View>
      <View style={styles.sessionCopy}>
        <View style={styles.sessionTitleLine}><View style={[styles.activityDot, { backgroundColor: session.currentSession ? colors.success : colors.textMuted }]} /><Text style={styles.sessionTitle} numberOfLines={1}>{label}</Text></View>
        <Text style={[styles.sessionTime, session.currentSession && styles.currentSessionTime]} numberOfLines={1}>{timeLabel(session)}</Text>
      </View>
      {session.currentSession ? <View style={styles.thisDeviceBadge}><Text style={styles.thisDeviceText}>This device</Text></View> : <TouchableOpacity testID="revoke-session" onPress={onRevoke} style={styles.sessionMenu} accessibilityRole="button" accessibilityLabel={`Sign out ${label}`} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><EllipsisVertical size={21} color={colors.textPrimary} strokeWidth={2} /></TouchableOpacity>}
      {session.trustedDeviceId != null ? <View style={styles.trustedBadge}><ShieldCheck size={12} color={colors.successText} strokeWidth={1.9} /><Text style={styles.trustedText}>Trusted</Text></View> : null}
    </View>
  );
}

function SessionSkeleton() {
  return <View testID="sessions-loading" accessibilityLabel="Loading security sessions"><View style={styles.sessionCard}>{[1, 2].map((item) => <View key={item} style={styles.sessionRow}><CasaSkeleton width={46} height={46} circle /><View style={styles.skeletonCopy}><CasaSkeleton width="56%" height={15} /><CasaSkeleton width="64%" height={12} style={styles.skeletonLine} /></View></View>)}</View></View>;
}

export const SecuritySessionsScreen: React.FC<Props> = ({ navigation }) => {
  const query = useOwnerSecuritySessions();
  const refetchSessions = query.refetch;
  const revokeOne = useRevokeSecuritySession();
  const revokeOthers = useRevokeOtherSecuritySessions();
  const [confirm, setConfirm] = useState<{ type: 'one' | 'others'; id?: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  useFocusEffect(useCallback(() => {
    if (query.isStale && !query.isFetching) void refetchSessions();
  }, [query.isFetching, query.isStale, refetchSessions]));

  const activeSessions = useMemo(() => (query.data ?? [])
    .filter((session) => !session.status || session.status === 'ACTIVE')
    .sort((left, right) => {
      if (left.currentSession !== right.currentSession) return left.currentSession ? -1 : 1;
      const leftTime = new Date(left.lastSeenAt ?? left.createdAt ?? 0).getTime();
      const rightTime = new Date(right.lastSeenAt ?? right.createdAt ?? 0).getTime();
      return rightTime - leftTime;
    }), [query.data]);
  const current = activeSessions.find((session) => session.currentSession);

  const refresh = async () => {
    setRefreshing(true);
    try { await query.refetch(); } finally { setRefreshing(false); }
  };
  const confirmRevoke = async () => {
    if (!confirm) return;
    const pending = confirm;
    setConfirm(null);
    try {
      if (pending.type === 'one' && pending.id != null) {
        await revokeOne.mutateAsync(pending.id);
        setFeedback({ variant: 'success', title: 'Device signed out', message: 'That device no longer has access.' });
      } else {
        await revokeOthers.mutateAsync();
        setFeedback({ variant: 'success', title: 'Other devices signed out', message: 'This device stays signed in.' });
      }
    } catch {
      setFeedback({ variant: 'error', title: pending.type === 'one' ? 'Couldn’t sign out that device' : 'Couldn’t sign out other devices', message: 'Please try again.' });
    }
  };

  return <View style={styles.screen}>
    <CasaScreenHeader title="Security & Sessions" onBack={() => navigation.goBack()} />
    <ScrollView testID="security-sessions-screen" showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} colors={[colors.primary]} />}>
      {feedback ? <CasaToast variant={feedback.variant} title={feedback.title} message={feedback.message} style={styles.feedback} /> : null}
      <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Active Sessions</Text>{!query.isPending && !query.isError ? <Text style={styles.sessionCount}>{activeSessions.length}</Text> : null}</View>
      {query.isPending ? <SessionSkeleton /> : query.isError ? <CasaErrorState title="Your sessions couldn’t be loaded." message="Please try again in a moment." retryLabel="Try Again" onRetry={() => void query.refetch()} /> : activeSessions.length === 0 ? <View style={styles.emptyCard}><UserRound size={28} color={colors.textMuted} /><Text style={styles.emptyTitle}>No active sessions</Text><Text style={styles.emptyCopy}>This account is only signed in on this device.</Text></View> : <View testID="sessions-list" style={styles.sessionCard}>{activeSessions.map((session) => <SessionRow key={session.id} session={session} onRevoke={() => setConfirm({ type: 'one', id: session.id })} />)}</View>}
      <TouchableOpacity
        testID="approve-web-sign-in"
        style={styles.qrCard}
        onPress={() => navigation.navigate('QrScanner')}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Approve web sign-in"
      >
        <View style={styles.qrIcon}><QrCode size={21} color={colors.primary} strokeWidth={1.8} /></View>
        <View style={styles.qrCopy}>
          <Text style={styles.qrTitle}>Approve web sign-in</Text>
          <Text style={styles.qrSubtitle}>Scan a QR code to sign in on the web</Text>
        </View>
        <ChevronRight size={18} color={colors.primary} strokeWidth={1.8} />
      </TouchableOpacity>
      <TouchableOpacity
        testID="temporary-web-sign-in-code"
        style={styles.codeCard}
        onPress={() => navigation.navigate('WebSignInCode')}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Use temporary web sign-in code"
      >
        <View style={styles.codeIcon}><KeyRound size={21} color="#5B55D9" strokeWidth={1.8} /></View>
        <View style={styles.qrCopy}>
          <Text style={styles.qrTitle}>Use a temporary sign-in code</Text>
          <Text style={styles.qrSubtitle}>Connect your browser without Face ID</Text>
        </View>
        <ChevronRight size={18} color="#5B55D9" strokeWidth={1.8} />
      </TouchableOpacity>
      {current && activeSessions.some((session) => !session.currentSession) ? <TouchableOpacity testID="revoke-other-sessions" style={styles.revokeAllCard} onPress={() => setConfirm({ type: 'others' })} activeOpacity={0.78} accessibilityRole="button" accessibilityLabel="Sign out all other devices"><View style={styles.revokeAllIcon}><LogOut size={21} color={colors.danger} strokeWidth={1.8} /></View><View style={styles.revokeAllCopy}><Text style={styles.revokeAllTitle}>Sign out all other devices</Text><Text style={styles.revokeAllSubtitle}>This device stays signed in</Text></View><ChevronRight size={18} color={colors.danger} strokeWidth={1.8} /></TouchableOpacity> : null}
    </ScrollView>
    <CasaBottomNavigation activeKey="Profile" onSelect={(key) => navigation.navigate('Main', { screen: key as keyof MainTabParamList })} />
    <CasaConfirmationSheet visible={confirm != null} title={confirm?.type === 'others' ? 'Sign out other devices?' : 'Sign out device?'} message={confirm?.type === 'others' ? 'Every other active device will need to sign in again. This device will stay connected.' : 'That device will lose access to your account.'} confirmLabel={confirm?.type === 'others' ? 'Sign out others' : 'Sign out device'} cancelLabel="Keep signed in" destructive loading={revokeOne.isPending || revokeOthers.isPending} onCancel={() => setConfirm(null)} onConfirm={() => void confirmRevoke()} />
  </View>;
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F7F8' },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 128 },
  feedback: { marginBottom: 11 },
  sectionTitle: { ...typography.cardHeading, fontSize: 16, lineHeight: 21, color: colors.textPrimary, marginLeft: 4, marginBottom: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  sessionCount: { ...typography.caption, color: colors.textMuted, backgroundColor: colors.surfaceSubtle, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 10 },
  sessionCard: { backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 21, borderWidth: 1, borderColor: '#FFFFFF', overflow: 'hidden', marginBottom: 14, ...shadows.card },
  sessionRow: { minHeight: 91, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider, position: 'relative' },
  deviceIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  currentDeviceIcon: { backgroundColor: '#EFF9F3' },
  otherDeviceIcon: { backgroundColor: colors.surfaceSubtle },
  sessionCopy: { flex: 1, minWidth: 0 },
  sessionTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  activityDot: { width: 7, height: 7, borderRadius: 4 },
  sessionTitle: { ...typography.cardHeading, fontSize: 15, lineHeight: 20, color: colors.textPrimary, flexShrink: 1 },
  sessionTime: { ...typography.secondary, color: colors.textSecondary, marginTop: 3 },
  currentSessionTime: { color: colors.successText },
  thisDeviceBadge: { alignSelf: 'flex-start', backgroundColor: colors.successSoft, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 6 },
  thisDeviceText: { ...typography.chip, fontSize: 11, color: colors.successText },
  sessionMenu: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  trustedBadge: { position: 'absolute', bottom: 9, right: 14, flexDirection: 'row', alignItems: 'center', gap: 3 },
  trustedText: { ...typography.caption, fontSize: 9, color: colors.successText },
  revokeAllCard: { minHeight: 74, borderRadius: 19, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: '#F9D7D5', paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  revokeAllIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#FFF8F7', alignItems: 'center', justifyContent: 'center' },
  revokeAllCopy: { flex: 1 },
  revokeAllTitle: { ...typography.cardHeading, fontSize: 14, color: colors.dangerText },
  revokeAllSubtitle: { ...typography.secondary, color: '#A55350', marginTop: 2 },
  qrCard: { minHeight: 72, borderRadius: 19, backgroundColor: '#FFF8F3', borderWidth: 1, borderColor: '#FFE4D5', paddingHorizontal: 15, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2, marginBottom: 12 },
  codeCard: { minHeight: 72, borderRadius: 19, backgroundColor: '#F3F2FF', borderWidth: 1, borderColor: '#DFDDFF', paddingHorizontal: 15, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -2, marginBottom: 12 },
  codeIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#E9E7FF', alignItems: 'center', justifyContent: 'center' },
  qrIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#FFF0E7', alignItems: 'center', justifyContent: 'center' },
  qrCopy: { flex: 1 },
  qrTitle: { ...typography.cardHeading, fontSize: 14, color: colors.textPrimary },
  qrSubtitle: { ...typography.secondary, color: colors.textSecondary, marginTop: 2 },
  emptyCard: { backgroundColor: colors.surface, borderRadius: 20, paddingVertical: 36, alignItems: 'center', gap: 8 },
  emptyTitle: { ...typography.cardHeading, color: colors.textPrimary },
  emptyCopy: { ...typography.secondary, color: colors.textSecondary, textAlign: 'center' },
  skeletonCopy: { flex: 1 },
  skeletonLine: { marginTop: 8 },
});

export { humanDevice, timeLabel };
