import React, { ReactNode, useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Activity, CalendarDays, Check, ChevronRight, Clock3, Home, Info, MapPin, Sparkles, UserRound, Zap } from 'lucide-react-native';
import { CasaScreenHeader } from '../../components/navigation/CasaScreenHeader';
import { CasaBottomNavigation, CasaEmptyState, CasaErrorState, CasaSkeleton, typography } from '../../design-system';
import { useOwnerActivityDetail } from '../../hooks/useActivity';
import { useOwnerProperties } from '../../hooks/useProperties';
import { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { ActivityOutcome, OwnerActivityActionResponse, OwnerActivityDetailResponse } from '../../types/activity';
import { activityCategoryLabel, activityOriginLabel } from '../../utils/activity-presentation';
import { detailActionCount, detailActionResult, detailDate, detailDuration, detailFailure, detailOutcomeLabel, detailSource } from '../../utils/activity-details';

const tones: Record<ActivityOutcome, { ink: string; tint: string; hero: string }> = {
  RUNNING: { ink: '#2864A9', tint: '#EAF2FF', hero: '#F0F5FC' },
  COMPLETED: { ink: '#167849', tint: '#E6F6ED', hero: '#F0F8F4' },
  PARTIAL: { ink: '#9B620B', tint: '#FFF1D9', hero: '#FFFAF1' },
  FAILED: { ink: '#C63740', tint: '#FFE5E7', hero: '#FFF3F4' },
  SKIPPED: { ink: '#636B78', tint: '#EDEFF2', hero: '#F3F4F6' },
};
const icons = { DEVICE: Home, SCENE: Sparkles, AUTOMATION: Zap, SCHEDULE: Clock3 };
type Props = NativeStackScreenProps<RootStackParamList, 'ActivityDetails'>;
type Row = { label: string; value?: string | null; icon?: ReactNode };

function DetailSection({ title, rows, children }: { title: string; rows?: Row[]; children?: ReactNode }) {
  const visible = rows?.filter((row) => row.value);
  if (rows && !visible?.length && !children) return null;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
    {visible?.length ? <View style={styles.rows}>{visible.map((row, index) => (
      <View key={row.label} style={[styles.row, index > 0 && styles.divider]} accessible accessibilityLabel={`${row.label}: ${row.value}`}>
        <View style={styles.rowIcon}>{row.icon ?? <Info size={15} color="#4F5662" strokeWidth={1.7} />}</View>
        <Text style={styles.rowLabel}>{row.label}</Text><Text style={styles.rowValue}>{row.value}</Text>
      </View>
    ))}</View> : null}
    {children}
  </View>;
}

function Outcome({ outcome, label }: { outcome: ActivityOutcome; label?: string }) {
  const tone = tones[outcome];
  return <View style={[styles.outcome, { backgroundColor: tone.tint }]}><Text style={[styles.outcomeText, { color: tone.ink }]}>{label ?? detailOutcomeLabel(outcome)}</Text></View>;
}

function ActionRow({ action, index }: { action: OwnerActivityActionResponse; index: number }) {
  const result = detailActionResult(action);
  const failure = detailFailure(action.safeFailureMessage);
  const time = detailDate(action.completedAt) ?? detailDate(action.startedAt);
  return <View testID={`activity-detail-action-${index}`} style={[styles.action, index > 0 && styles.divider]} accessible
    accessibilityLabel={[action.deviceName, action.roomName, action.actionLabel, result, time, failure].filter(Boolean).join(', ')}>
    <View style={[styles.actionIcon, { backgroundColor: tones[action.outcome].tint }]}>{action.outcome === 'COMPLETED'
      ? <Check size={19} color={tones[action.outcome].ink} strokeWidth={1.8} /> : <Home size={19} color={tones[action.outcome].ink} strokeWidth={1.7} />}</View>
    <View style={styles.actionCopy}>
      {action.deviceName ? <Text style={styles.actionName}>{action.deviceName}</Text> : null}
      {action.roomName ? <Text style={styles.secondary}>{action.roomName}</Text> : null}
      {action.actionLabel ? <Text style={styles.actionLabel}>{action.actionLabel}</Text> : null}
      <View style={styles.actionFooter}><Outcome outcome={action.outcome} label={result} />{time ? <Text style={styles.actionTime}>{time}</Text> : null}</View>
      {failure ? <Text style={styles.actionFailure}>{failure}</Text> : null}
    </View>
  </View>;
}

function DetailsSkeleton() {
  return <View testID="activity-detail-skeleton" accessibilityLabel="Loading activity details">
    <View style={[styles.hero, styles.skeletonHero]}><CasaSkeleton width={52} circle /><View style={styles.heroCopy}><CasaSkeleton width="85%" height={17} /><CasaSkeleton width="65%" height={12} style={styles.skeletonLine} /></View></View>
    {[5, 3, 2].map((count, section) => <View key={section} style={styles.section}>
      <CasaSkeleton width={132} height={15} style={styles.skeletonHeading} />
      {Array.from({ length: count }, (_, index) => <View style={styles.row} key={index}><CasaSkeleton width={22} circle /><CasaSkeleton width="30%" height={11} /><View style={styles.flex} /><CasaSkeleton width="35%" height={11} /></View>)}
    </View>)}
  </View>;
}

function DetailContent({ detail, onSource }: { detail: OwnerActivityDetailResponse; onSource?: () => void }) {
  const Icon = icons[detail.category];
  const tone = tones[detail.outcome];
  const occurred = detailDate(detail.occurredAt);
  const failure = detailFailure(detail.failureMessage) ?? (detail.outcome === 'FAILED' ? "Activity couldn't complete." : null);
  const count = detailActionCount(detail);
  const actor = detail.actorLabel ? (detail.actorLabel === 'You' ? 'You' : 'Household member') : null;
  const overview: Row[] = [
    { label: 'Result', value: detailOutcomeLabel(detail.outcome), icon: <Info size={15} color={tone.ink} /> },
    { label: 'Activity', value: detail.title, icon: <Icon size={15} color="#4F5662" /> },
    { label: 'Occurred', value: occurred, icon: <CalendarDays size={15} color="#4F5662" /> },
    { label: 'Planned', value: detail.category === 'SCHEDULE' ? detailDate(detail.plannedAt) : null, icon: <CalendarDays size={15} color="#4F5662" /> },
    { label: 'Started', value: detailDate(detail.startedAt), icon: <Clock3 size={15} color="#4F5662" /> },
    { label: 'Completed', value: detailDate(detail.completedAt), icon: <Check size={15} color="#4F5662" /> },
    { label: 'Duration', value: detailDuration(detail.durationMs), icon: <Clock3 size={15} color="#4F5662" /> },
  ];
  const origin: Row[] = [
    { label: 'Origin', value: activityOriginLabel(detail.origin), icon: <Zap size={15} color="#4F5662" /> },
    { label: 'Started by', value: detail.origin === 'MANUAL' ? actor : null, icon: <UserRound size={15} color="#4F5662" /> },
    { label: 'Property', value: detail.propertyName, icon: <MapPin size={15} color="#4F5662" /> },
    { label: 'Room', value: detail.roomName, icon: <MapPin size={15} color="#4F5662" /> },
    { label: 'Device', value: detail.category === 'DEVICE' ? detail.deviceName : null, icon: <Home size={15} color="#4F5662" /> },
    { label: 'Automation', value: detail.category === 'AUTOMATION' ? detail.automationName : null, icon: <Zap size={15} color="#4F5662" /> },
    { label: 'Schedule', value: detail.category === 'SCHEDULE' ? detail.scheduleName : null, icon: <Clock3 size={15} color="#4F5662" /> },
    { label: 'Scene', value: detail.sceneName, icon: <Sparkles size={15} color="#4F5662" /> },
    { label: 'Trigger', value: detail.category === 'AUTOMATION' ? detail.triggerSummary : null },
  ];
  return <View testID="activity-detail-content">
    <View style={[styles.hero, { backgroundColor: tone.hero }]}>
      <View style={[styles.heroIcon, { backgroundColor: tone.tint }]}><Icon size={28} color={tone.ink} strokeWidth={1.65} /></View>
      <View style={styles.heroCopy}>
        <View style={styles.heroTop}><Text style={styles.heroTitle}>{detail.title}</Text><Outcome outcome={detail.outcome} /></View>
        <Text style={styles.heroSummary}>{detail.description || activityOriginLabel(detail.origin)}</Text>
        {occurred ? <View style={styles.heroTime}><CalendarDays size={14} color="#616B7B" /><Text style={styles.heroTimeText}>{occurred}</Text></View> : null}
      </View>
    </View>
    <DetailSection title="Activity Overview" rows={overview} />
    <DetailSection title="Origin" rows={origin}>
      {onSource ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={`View ${activityCategoryLabel(detail.category)}`} onPress={onSource} style={styles.sourceLink} activeOpacity={0.75}>
        <Text style={styles.sourceText}>View {activityCategoryLabel(detail.category)}</Text><ChevronRight size={17} color="#B5481B" />
      </TouchableOpacity> : null}
    </DetailSection>
    {failure ? <DetailSection title={detail.outcome === 'SKIPPED' ? 'What happened' : 'About this result'}><View style={styles.explanation}><Info size={18} color={tone.ink} /><Text style={styles.explanationText}>{failure}</Text></View></DetailSection> : null}
    {detail.category !== 'DEVICE' && (count || detail.actions?.length) ? <DetailSection title="Actions">
      {count ? <Text style={[styles.count, detail.outcome === 'PARTIAL' && { color: tones.PARTIAL.ink }]}>{count}</Text> : null}
      {detail.actions?.length ? <View style={styles.rows}>{detail.actions.map((action, index) => <ActionRow key={index} action={action} index={index} />)}</View> : null}
    </DetailSection> : null}
  </View>;
}

export function ActivityDetailsScreen({ route, navigation }: Props) {
  const { propertyId, activityKey } = route.params;
  const insets = useSafeAreaInsets();
  const selected = useAppStore((state) => state.selectedPropertyId);
  const properties = useOwnerProperties();
  const effectivePropertyId = resolveEffectivePropertyId(selected, properties.data);
  const validRoute = Number.isSafeInteger(propertyId) && propertyId > 0 && typeof activityKey === 'string' && activityKey.length > 0;
  const inScope = validRoute && effectivePropertyId === propertyId && (selected == null || selected === propertyId);
  const query = useOwnerActivityDetail(inScope ? propertyId : null, inScope ? activityKey : null);
  const redirected = useRef(false);
  useEffect(() => {
    if (!properties.isPending && !properties.isError && !inScope && !redirected.current) {
      redirected.current = true;
      navigation.goBack();
    }
  }, [inScope, navigation, properties.isError, properties.isPending]);
  const detail = inScope && query.data?.activityKey === activityKey && query.data.propertyId === propertyId ? query.data : null;
  const status = (query.error as { statusCode?: number } | null)?.statusCode;
  const unavailable = !validRoute || (!properties.isPending && !properties.isError && !inScope) || status === 404 || status === 403
    || (inScope && query.data != null && !detail);
  const source = detail ? detailSource(detail, propertyId) : null;
  const openSource = () => {
    if (!inScope || !source) return;
    switch (source.type) {
      case 'DEVICE': navigation.navigate('DeviceDetails', { deviceId: source.id }); break;
      case 'SCENE': navigation.navigate('SceneDetails', { sceneId: source.id, propertyId }); break;
      case 'AUTOMATION': navigation.navigate('AutomationDetails', { automationId: source.id, propertyId }); break;
      case 'SCHEDULE': navigation.navigate('ScheduleDetails', { scheduleId: source.id, propertyId }); break;
    }
  };
  return <View style={styles.screen}>
    <CasaScreenHeader title="Activity Details" onBack={() => navigation.goBack()} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 112 }]}>
      {unavailable ? <CasaEmptyState title="This activity is no longer available." description="Return to your activity to see the latest history." icon={<Activity size={26} color="#777D88" />} />
        : properties.isError || query.isError ? <CasaErrorState title="Activity details couldn't be loaded." message="Please try again in a moment." retryLabel="Try Again" onRetry={() => { void (properties.isError ? properties.refetch() : query.refetch()); }} />
          : properties.isPending || !detail ? <DetailsSkeleton /> : <DetailContent detail={detail} onSource={source ? openSource : undefined} />}
    </ScrollView>
    <CasaBottomNavigation activeKey="Home" onSelect={(key) => navigation.navigate('Main', { screen: key as keyof MainTabParamList })} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F7F8' }, content: { paddingHorizontal: 20, flexGrow: 1 }, flex: { flex: 1 },
  hero: { borderRadius: 18, padding: 14, minHeight: 96, flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(235,226,227,0.3)' },
  heroIcon: { width: 51, height: 51, borderRadius: 27, alignItems: 'center', justifyContent: 'center' }, heroCopy: { flex: 1, minWidth: 0 },
  heroTop: { flexDirection: 'row', gap: 7, alignItems: 'flex-start', justifyContent: 'space-between' }, heroTitle: { ...typography.cardHeading, fontSize: 16, lineHeight: 21, color: '#17191D', flex: 1 },
  heroSummary: { ...typography.secondary, fontSize: 12, color: '#616B7B', lineHeight: 18, marginTop: 5 },
  heroTime: { flexDirection: 'row', gap: 6, marginTop: 7, alignItems: 'center' }, heroTimeText: { ...typography.caption, flex: 1, color: '#616B7B', fontSize: 11, lineHeight: 16 },
  outcome: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' }, outcomeText: { ...typography.caption, fontSize: 10, lineHeight: 15, fontWeight: '600' },
  section: { borderRadius: 18, padding: 12, backgroundColor: 'rgba(255,255,255,0.95)', borderWidth: 1, borderColor: '#FFFFFF', marginBottom: 9, shadowColor: '#B2B6BD', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.035, shadowRadius: 10 },
  sectionTitle: { ...typography.cardHeading, fontSize: 14, lineHeight: 20, marginBottom: 9, color: '#17191D' },
  rows: { borderRadius: 12, borderWidth: 1, borderColor: '#F0F1F4', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 36, paddingHorizontal: 8, paddingVertical: 8, gap: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ECEEF2' },
  rowIcon: { width: 23, height: 23, borderRadius: 12, backgroundColor: '#F5F5F6', justifyContent: 'center', alignItems: 'center' },
  rowLabel: { ...typography.secondary, fontSize: 11, color: '#252A33', width: 65 }, rowValue: { ...typography.secondary, fontSize: 11, lineHeight: 17, color: '#17191D', flex: 1, textAlign: 'right' },
  sourceLink: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, paddingHorizontal: 8, marginTop: 4 }, sourceText: { ...typography.bodyMedium, fontSize: 12, color: '#B5481B' },
  count: { ...typography.secondary, fontSize: 12, marginBottom: 10, color: '#626B77' },
  action: { padding: 10, flexDirection: 'row', gap: 10 }, actionIcon: { width: 32, height: 32, borderRadius: 17, justifyContent: 'center', alignItems: 'center' }, actionCopy: { flex: 1, minWidth: 0 },
  actionName: { ...typography.bodyMedium, fontSize: 12, lineHeight: 18, color: '#242832' }, secondary: { ...typography.caption, color: '#737B89', lineHeight: 16 },
  actionLabel: { ...typography.secondary, fontSize: 12, color: '#454D5A', lineHeight: 18, marginTop: 3 }, actionFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginTop: 6 }, actionTime: { ...typography.caption, fontSize: 10, color: '#737B89', lineHeight: 15 },
  actionFailure: { ...typography.caption, lineHeight: 17, color: '#A83C44', marginTop: 7 },
  explanation: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', padding: 7 }, explanationText: { ...typography.secondary, fontSize: 12, lineHeight: 19, flex: 1, color: '#565F6D' },
  skeletonHero: { backgroundColor: '#F2F3F5' }, skeletonLine: { marginTop: 12 }, skeletonHeading: { marginBottom: 10 },
});
