/**
 * CASAHOST Owner Mobile — M6-R4 Schedule Details
 *
 * The detail view is deliberately read-only for schedule configuration. It
 * renders server-authoritative schedule data, the linked Scene summary and a
 * bounded execution history. Editing, lifecycle changes and deletion continue
 * through the existing M6-R3 contracts.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Info,
  ListChecks,
  MoreHorizontal,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOwnerProperties } from '../../hooks/useProperties';
import {
  useDeleteSchedule,
  useOwnerSchedule,
  useOwnerScheduleRuns,
  useUpdateSchedule,
} from '../../hooks/useSchedules';
import { useOwnerScene } from '../../hooks/useScenes';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { RootStackParamList } from '../../navigation/types';
import {
  CasaBottomNavigation,
  CasaButton,
  CasaCard,
  CasaConfirmationSheet,
  CasaErrorState,
  CasaIconButton,
  CasaScreen,
  CasaSkeleton,
  CasaStatusChip,
  CasaToggle,
  colors,
  radii,
  shadows,
  spacing,
  typography,
} from '../../design-system';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';
import { formatLocalTime, formatRecurrence } from './ScheduleScreen';
import {
  getScheduleToggleErrorFeedback,
  scheduleNeedsFutureTimeBeforeEnable,
} from './scheduleEnablement';
import { ScheduleRunDto, ScheduleRunStatus } from '../../types/schedule';

type DetailsRoute = RouteProp<RootStackParamList, 'ScheduleDetails'>;
type Navigation = NativeStackNavigationProp<RootStackParamList>;

const HISTORY_PAGE_SIZE = 5;

const RUN_STATUS_LABELS: Record<ScheduleRunStatus, string> = {
  PENDING: 'Scheduled',
  CLAIMED: 'Preparing',
  TRIGGERED: 'Running',
  SUCCESS: 'Completed',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
};

function runStatusVariant(status: ScheduleRunStatus): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (status === 'SUCCESS') return 'success';
  if (status === 'FAILED') return 'danger';
  if (status === 'SKIPPED') return 'neutral';
  if (status === 'TRIGGERED') return 'info';
  return 'warning';
}

function humanDateTime(value: string | null | undefined): string {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Schedule boundaries are calendar dates, not midnight instants. */
function humanCalendarDate(value: string | null | undefined): string {
  if (!value) return 'Not available';
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
  if (!match) return humanDateTime(value);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return 'Not available';
  return new Intl.DateTimeFormat([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function humanCapability(value: string | null | undefined): string {
  if (!value) return 'Scene action';
  return value
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function sceneIconColor(iconKey: string | null | undefined): string {
  const key = iconKey?.toLowerCase() ?? '';
  if (key.includes('night') || key.includes('sleep')) return '#7C3AED';
  if (key.includes('energy') || key.includes('eco')) return '#059669';
  if (key.includes('movie') || key.includes('cinema')) return '#2563EB';
  return colors.primary;
}

function pageNumber(data: { number?: number; page?: { number: number } }): number {
  return data.number ?? data.page?.number ?? 0;
}

function totalPages(data: { totalPages?: number; page?: { totalPages: number } }): number | null {
  const value = data.totalPages ?? data.page?.totalPages;
  return typeof value === 'number' ? value : null;
}

export const ScheduleDetailsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const route = useRoute<DetailsRoute>();
  const { showFeedback } = useCommandFeedback();
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties, isLoading: propertiesLoading } = useOwnerProperties();

  const propertyId =
    resolveEffectivePropertyId(selectedPropertyId, properties) ?? route.params?.propertyId ?? null;
  const scheduleId = route.params?.scheduleId ?? null;
  const detail = useOwnerSchedule(propertyId, scheduleId);
  const schedule = detail.data?.propertyId === propertyId ? detail.data : undefined;
  const scene = useOwnerScene(propertyId, schedule?.sceneId ?? null);
  const linkedScene = scene.data?.propertyId === propertyId ? scene.data : undefined;
  const updateMutation = useUpdateSchedule(propertyId);
  const deleteMutation = useDeleteSchedule(propertyId);

  const [historyPage, setHistoryPage] = useState(0);
  const [historyRows, setHistoryRows] = useState<ScheduleRunDto[]>([]);
  const [activeTab, setActiveTab] = useState<'Details' | 'Execution History'>('Details');
  const [showDeleteSheet, setShowDeleteSheet] = useState(false);
  const historyScopeRef = useRef(`${propertyId ?? 0}:${scheduleId ?? 0}`);
  const history = useOwnerScheduleRuns(propertyId, scheduleId, {
    page: historyPage,
    limit: HISTORY_PAGE_SIZE,
  });

  useEffect(() => {
    const scope = `${propertyId ?? 0}:${scheduleId ?? 0}`;
    if (historyScopeRef.current === scope) return;
    historyScopeRef.current = scope;
    setHistoryPage(0);
    setHistoryRows([]);
  }, [propertyId, scheduleId]);

  useEffect(() => {
    if (!history.data) return;
    const currentPage = pageNumber(history.data);
    const timer = setTimeout(() => {
      setHistoryRows((current) => {
        if (currentPage === 0) return history.data?.content ?? [];
        const seen = new Set(current.map((row) => row.id));
        return [...current, ...(history.data?.content ?? []).filter((row) => !seen.has(row.id))];
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [history.data]);

  const canLoadMore = useMemo(() => {
    if (!history.data || history.data.content.length === 0) return false;
    const pages = totalPages(history.data);
    if (pages != null) return pageNumber(history.data) < pages - 1;
    return history.data.content.length >= HISTORY_PAGE_SIZE;
  }, [history.data]);

  const nextRunLabel = schedule?.nextRunAt ? humanDateTime(schedule.nextRunAt) : 'No upcoming run';
  const lastRunLabel = schedule?.lastRunAt ? humanDateTime(schedule.lastRunAt) : 'No runs yet';

  const hasPassedScheduleTime = schedule
    ? !schedule.enabled && scheduleNeedsFutureTimeBeforeEnable(schedule)
    : false;

  const showPassedScheduleFeedback = () => {
    showFeedback({
      type: 'info',
      title: 'Schedule time has passed',
      subtitle: 'Edit the time to enable this schedule.',
      durationMs: 4200,
    });
  };

  const handleToggle = (enabled: boolean) => {
    if (!schedule || updateMutation.isPending) return;
    if (enabled && scheduleNeedsFutureTimeBeforeEnable(schedule)) {
      showPassedScheduleFeedback();
      return;
    }
    updateMutation.mutateToggle(schedule.id, enabled, {
      onSuccess: () => {
        showFeedback({
          type: 'success',
          title: enabled ? 'Schedule enabled' : 'Schedule disabled',
          subtitle: `“${schedule.name}” is now ${enabled ? 'active' : 'paused'}.`,
          durationMs: 3200,
        });
      },
      onError: (error) => {
        const feedback = getScheduleToggleErrorFeedback(error);
        showFeedback({
          ...feedback,
          durationMs: feedback.type === 'info' ? 4200 : 3800,
        });
      },
    });
  };

  const handleDelete = async () => {
    if (!schedule) return;
    try {
      await deleteMutation.mutateAsync(schedule.id);
      setShowDeleteSheet(false);
      showFeedback({
        type: 'success',
        title: 'Schedule deleted',
        subtitle: `“${schedule.name}” has been removed.`,
        durationMs: 3200,
      });
      navigation.goBack();
    } catch {
      showFeedback({
        type: 'error',
        title: 'Couldn’t delete schedule',
        subtitle: 'Please try again.',
        durationMs: 3800,
      });
    }
  };

  if (propertiesLoading || detail.isLoading) {
    return (
      <CasaScreen backgroundColor={colors.background} floatingNavigation="visible">
        <View style={styles.loadingState}>
          <CasaSkeleton height={52} borderRadius={radii.card} />
          <CasaSkeleton height={238} borderRadius={radii.cardProminent} />
          <CasaSkeleton height={180} borderRadius={radii.card} />
        </View>
      </CasaScreen>
    );
  }

  if (detail.isError || !schedule) {
    return (
      <CasaScreen backgroundColor={colors.background} floatingNavigation="visible">
        <View style={styles.errorState}>
          <CasaErrorState
            title="Schedule unavailable"
            message="We couldn’t load this schedule. Please try again."
            onRetry={() => void detail.refetch()}
          />
        </View>
      </CasaScreen>
    );
  }

  const sceneActions = linkedScene?.actions ?? [];
  const actionCount = linkedScene?.actionCount ?? sceneActions.length;

  return (
    <View style={styles.root}>
      <CasaScreen
        backgroundColor={colors.background}
        scrollable
        floatingNavigation="visible"
        contentContainerStyle={styles.content}
      >
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top * 0.15, spacing.xs) }]}>
          <CasaIconButton
            icon={<ArrowLeft size={20} color={colors.textPrimary} />}
            onPress={() => navigation.goBack()}
            accessibilityLabel="Go back"
            variant="outline"
            size={42}
          />
          <View style={styles.topTitleCol}>
            <Text style={styles.topTitle}>Schedule details</Text>
            <Text style={styles.topSubtitle}>A clear view of what happens next</Text>
          </View>
          <CasaIconButton
            icon={<MoreHorizontal size={20} color={colors.textPrimary} />}
            onPress={() => navigation.navigate('ScheduleEdit', { scheduleId: schedule.id, propertyId: propertyId ?? undefined })}
            accessibilityLabel="Edit schedule"
            testID="schedule-details-edit"
            variant="outline"
            size={42}
          />
        </View>

        <View style={styles.heroShell}>
          <ImageBackground
            source={require('../../../assets/schedule-hero-interior.jpg')}
            resizeMode="cover"
            style={styles.heroImage}
            imageStyle={styles.heroImageRadius}
          >
            <View style={styles.heroShade} />
            <View style={styles.heroTopRow}>
              <View style={styles.heroIconBadge}>
                <Clock3 size={22} color="#FFFFFF" strokeWidth={2.2} />
              </View>
              <View style={styles.heroControlGroup}>
                {hasPassedScheduleTime ? (
                  <CasaIconButton
                    icon={<Info size={16} color="#FFFFFF" strokeWidth={2.3} />}
                    onPress={showPassedScheduleFeedback}
                    accessibilityLabel="Why this schedule cannot be enabled"
                    testID="schedule-details-past-info"
                    variant="ghost"
                    size={32}
                  />
                ) : null}
                <CasaToggle
                  value={schedule.enabled}
                  onValueChange={handleToggle}
                  disabled={updateMutation.isPending || hasPassedScheduleTime}
                  accessibilityLabel="Toggle schedule active state"
                  testID="schedule-details-toggle"
                />
              </View>
            </View>
            <View style={styles.heroCopy}>
              <Text style={styles.heroKicker}>CASAHOST SCHEDULE</Text>
              <Text style={styles.heroTitle}>{schedule.name}</Text>
              <View style={styles.heroStatusRow}>
                <View style={[styles.heroStatusDot, { backgroundColor: schedule.enabled ? '#34D399' : '#CBD5E1' }]} />
                <Text style={styles.heroStatusText}>{schedule.enabled ? 'Enabled' : 'Disabled'}</Text>
              </View>
            </View>
          </ImageBackground>
        </View>

        <View style={styles.segmentContainer} accessibilityRole="tablist">
          <TouchableOpacity
            onPress={() => setActiveTab('Details')}
            style={[styles.segmentTab, activeTab === 'Details' && styles.segmentTabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'Details' }}
            accessibilityLabel="Schedule details"
            testID="schedule-details-tab"
          >
            <Text style={[styles.segmentTabText, activeTab === 'Details' && styles.segmentTabTextActive]}>
              Details
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setActiveTab('Execution History')}
            style={[styles.segmentTab, activeTab === 'Execution History' && styles.segmentTabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'Execution History' }}
            accessibilityLabel="Execution history"
            testID="schedule-execution-history-tab"
          >
            <Text style={[styles.segmentTabText, activeTab === 'Execution History' && styles.segmentTabTextActive]}>
              Execution History
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'Details' ? <>
        <View style={styles.timeCard}>
          <View style={styles.timeCardMain}>
            <Text style={styles.timeValue}>{formatLocalTime(schedule.localTime) || '—'}</Text>
            <Text style={styles.timezoneText}>{schedule.timezone}</Text>
          </View>
          <View style={styles.recurrenceBadge}>
            <CalendarDays size={15} color={colors.primary} />
            <Text style={styles.recurrenceText}>
              {formatRecurrence(schedule.recurrenceType, schedule.daysOfWeek, schedule.startDate)}
            </Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <CasaCard padding="compact" elevation="subtle" style={styles.statCard}>
            <View style={[styles.statIcon, { backgroundColor: colors.primarySoft }]}>
              <Play size={15} color={colors.primary} />
            </View>
            <Text style={styles.statLabel}>Next run</Text>
            <Text style={styles.statValue} numberOfLines={2}>{nextRunLabel}</Text>
          </CasaCard>
          <CasaCard padding="compact" elevation="subtle" style={styles.statCard}>
            <View style={[styles.statIcon, { backgroundColor: colors.infoSoft }]}>
              <Clock3 size={15} color={colors.info} />
            </View>
            <Text style={styles.statLabel}>Last run</Text>
            <Text style={styles.statValue} numberOfLines={2}>{lastRunLabel}</Text>
          </CasaCard>
        </View>

        <CasaCard padding="base" elevation="card" style={styles.sceneCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeadingWrap}>
              <View style={[styles.sceneIcon, { backgroundColor: `${sceneIconColor(linkedScene?.iconKey)}18` }]}>
                <Sparkles size={18} color={sceneIconColor(linkedScene?.iconKey)} />
              </View>
              <View style={styles.sectionTitleCol}>
                <Text style={styles.sectionEyebrow}>THEN DO THIS</Text>
                <Text style={styles.sectionTitle}>{linkedScene?.name ?? schedule.sceneName ?? 'Linked scene'}</Text>
              </View>
            </View>
            <View style={styles.countBadge}>
              <ListChecks size={14} color={colors.textSecondary} />
              <Text style={styles.countText}>{actionCount} {actionCount === 1 ? 'action' : 'actions'}</Text>
            </View>
          </View>
          {linkedScene?.description ? <Text style={styles.sceneDescription}>{linkedScene.description}</Text> : null}
          {scene.isLoading ? (
            <View style={styles.sceneLoading}><ActivityIndicator size="small" color={colors.primary} /></View>
          ) : scene.isError || !linkedScene ? (
            <View style={styles.inlineNotice}>
              <Info size={15} color={colors.textMuted} />
              <Text style={styles.inlineNoticeText}>Scene details are not available right now.</Text>
            </View>
          ) : sceneActions.length > 0 ? (
            <View style={styles.actionList}>
              {sceneActions.slice(0, 4).map((action, index) => (
                <View key={action.id} style={styles.actionRow}>
                  <View style={styles.actionOrder}><Text style={styles.actionOrderText}>{index + 1}</Text></View>
                  <View style={styles.actionCopy}>
                    <Text style={styles.actionTitle} numberOfLines={1}>
                      {action.deviceDisplayName || 'Device action'}
                    </Text>
                    <Text style={styles.actionSubtitle} numberOfLines={1}>{humanCapability(action.capabilityCode)}</Text>
                  </View>
                  <Check size={16} color={action.enabled ? colors.success : colors.textMuted} />
                </View>
              ))}
              {sceneActions.length > 4 ? <Text style={styles.moreActions}>+ {sceneActions.length - 4} more actions</Text> : null}
            </View>
          ) : (
            <View style={styles.inlineNotice}>
              <Info size={15} color={colors.textMuted} />
              <Text style={styles.inlineNoticeText}>This scene has no active actions.</Text>
            </View>
          )}
        </CasaCard>

        <CasaCard padding="base" elevation="card" style={styles.detailsCard}>
          <View style={styles.sectionTitleLine}>
            <Text style={styles.sectionTitle}>Schedule settings</Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('ScheduleEdit', { scheduleId: schedule.id, propertyId: propertyId ?? undefined })}
              style={styles.editLinkTarget}
              hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel="Edit schedule settings"
              testID="schedule-details-edit-settings"
            >
              <Text style={styles.editLink}>Edit</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.detailLine}>
            <Text style={styles.detailLabel}>Starts</Text>
            <Text testID="schedule-details-start-date" style={styles.detailValue}>{humanCalendarDate(schedule.startDate)}</Text>
          </View>
          {schedule.endDate ? (
            <View style={styles.detailLine}>
              <Text style={styles.detailLabel}>Ends</Text>
              <Text testID="schedule-details-end-date" style={styles.detailValue}>{humanCalendarDate(schedule.endDate)}</Text>
            </View>
          ) : null}
          <View style={styles.detailLine}>
            <Text style={styles.detailLabel}>Timezone</Text>
            <Text style={styles.detailValue} numberOfLines={1}>{schedule.timezone}</Text>
          </View>
        </CasaCard>
        </> : null}

        {activeTab === 'Execution History' ? <View style={styles.historySection}>
          <View style={styles.sectionTitleLine}>
            <View>
              <Text style={styles.sectionTitle}>Execution history</Text>
              <Text style={styles.sectionSubtitle}>A recent record of this schedule</Text>
            </View>
            {history.isFetching && !history.isLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
          </View>
          {history.isLoading ? (
            <View style={styles.historyList}>
              {[1, 2, 3].map((item) => <CasaSkeleton key={item} height={74} borderRadius={radii.card} />)}
            </View>
          ) : history.isError ? (
            <View style={styles.historyError}>
              <CasaErrorState
                title="History unavailable"
                message="We couldn’t load recent runs. Please try again."
                onRetry={() => void history.refetch()}
              />
            </View>
          ) : historyRows.length === 0 ? (
            <CasaCard padding="relaxed" elevation="subtle" style={styles.emptyHistory}>
              <Clock3 size={24} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>No runs yet</Text>
              <Text style={styles.emptyText}>Completed schedule activity will appear here.</Text>
            </CasaCard>
          ) : (
            <View style={styles.historyList}>
              {historyRows.map((run) => (
                <CasaCard key={run.id} padding="compact" elevation="subtle" style={styles.runCard}>
                  <View style={styles.runIconWrap}>
                    <Clock3 size={17} color={colors.textSecondary} />
                  </View>
                  <View style={styles.runCopy}>
                    <Text style={styles.runDate}>{humanDateTime(run.plannedAt)}</Text>
                    <Text style={styles.runSecondary} numberOfLines={1}>
                      {run.completedAt ? `Finished ${humanDateTime(run.completedAt)}` : 'Activity recorded'}
                    </Text>
                    {run.status === 'FAILED' ? <Text style={styles.runFailure} numberOfLines={1}>{run.failureMessage || 'This run couldn’t complete.'}</Text> : null}
                  </View>
                  <CasaStatusChip label={RUN_STATUS_LABELS[run.status] ?? 'Scheduled'} variant={runStatusVariant(run.status)} size="sm" showDot={false} />
                </CasaCard>
              ))}
              {canLoadMore ? (
                <CasaButton
                  label={history.isFetching ? 'Loading…' : 'Load more'}
                  onPress={() => setHistoryPage((page) => page + 1)}
                  variant="outline"
                  size="sm"
                  disabled={history.isFetching}
                  testID="schedule-history-load-more"
                  rightIcon={<ChevronRight size={15} color={colors.textPrimary} />}
                />
              ) : null}
            </View>
          )}
        </View> : null}

        {activeTab === 'Details' ? (
          <CasaButton
            label="Delete schedule"
            onPress={() => setShowDeleteSheet(true)}
            variant="ghost"
            leftIcon={<Trash2 size={16} color={colors.danger} />}
            textStyle={{ color: colors.danger }}
            testID="schedule-details-delete"
          />
        ) : null}
      </CasaScreen>

      <CasaBottomNavigation
        activeKey="Schedule"
        onSelect={(key) => navigation.navigate('Main', { screen: key as 'Home' | 'Rooms' | 'Automations' | 'Schedule' | 'Profile' })}
      />

      <CasaConfirmationSheet
        visible={showDeleteSheet}
        onCancel={() => setShowDeleteSheet(false)}
        onConfirm={() => void handleDelete()}
        title="Delete this schedule?"
        message="This schedule will no longer run. Its history will remain available where supported."
        confirmLabel="Delete schedule"
        cancelLabel="Keep schedule"
        destructive
        loading={deleteMutation.isPending}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: spacing.xs, paddingBottom: spacing.xl },
  loadingState: { gap: spacing.md, paddingTop: spacing.base },
  errorState: { flex: 1, justifyContent: 'center', paddingBottom: spacing.massive },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  topTitleCol: { flex: 1, alignItems: 'center' },
  topTitle: { ...typography.screenHeading, fontSize: 20, color: colors.textPrimary },
  topSubtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  heroShell: { height: 244, borderRadius: radii.cardProminent, overflow: 'hidden', marginBottom: spacing.md, ...shadows.card },
  heroImage: { flex: 1, justifyContent: 'space-between' },
  heroImageRadius: { borderRadius: radii.cardProminent },
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(17, 15, 13, 0.43)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.base },
  heroControlGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  heroIconBadge: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 90, 10, 0.9)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  heroCopy: { paddingHorizontal: spacing.base, paddingBottom: spacing.xl },
  heroKicker: { fontSize: 10, letterSpacing: 1.4, fontWeight: '800', color: 'rgba(255,255,255,0.76)' },
  heroTitle: { color: '#FFFFFF', fontSize: 26, lineHeight: 32, fontWeight: '800', marginTop: 4 },
  heroStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm },
  heroStatusDot: { width: 8, height: 8, borderRadius: 4 },
  heroStatusText: { color: 'rgba(255,255,255,0.84)', fontSize: 13, fontWeight: '700' },
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    ...shadows.subtle,
  },
  segmentTab: {
    flex: 1,
    minHeight: 42,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  segmentTabActive: { backgroundColor: colors.primary },
  segmentTabText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  segmentTabTextActive: { color: colors.textInverse },
  timeCard: { backgroundColor: colors.surface, borderRadius: radii.card, borderWidth: 1, borderColor: colors.border, padding: spacing.base, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md, ...shadows.subtle },
  timeCardMain: { flex: 1 },
  timeValue: { fontSize: 30, lineHeight: 34, fontWeight: '800', letterSpacing: -0.8, color: colors.textPrimary },
  timezoneText: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
  recurrenceBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.primarySoft, maxWidth: '54%' },
  recurrenceText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  statCard: { flex: 1, marginBottom: 0, minHeight: 104 },
  statIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  statLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
  statValue: { fontSize: 13, color: colors.textPrimary, fontWeight: '700', marginTop: 3 },
  sceneCard: { marginBottom: spacing.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionHeadingWrap: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: spacing.sm },
  sceneIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sectionTitleCol: { flex: 1 },
  sectionEyebrow: { fontSize: 10, letterSpacing: 1.1, color: colors.textMuted, fontWeight: '800' },
  sectionTitle: { fontSize: 16, color: colors.textPrimary, fontWeight: '800', marginTop: 2 },
  countBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: colors.surfaceSubtle },
  countText: { fontSize: 11, color: colors.textSecondary, fontWeight: '700' },
  sceneDescription: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  sceneLoading: { paddingVertical: spacing.base, alignItems: 'center' },
  inlineNotice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceSubtle, borderRadius: radii.md, padding: spacing.sm, marginTop: spacing.md },
  inlineNoticeText: { flex: 1, fontSize: 12, color: colors.textSecondary },
  actionList: { marginTop: spacing.md },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.borderLight },
  actionOrder: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  actionOrderText: { fontSize: 11, color: colors.textSecondary, fontWeight: '800' },
  actionCopy: { flex: 1 },
  actionTitle: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  actionSubtitle: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  moreActions: { fontSize: 12, color: colors.textSecondary, fontWeight: '700', paddingTop: spacing.xs, paddingLeft: 32 },
  detailsCard: { marginBottom: spacing.xl },
  sectionTitleLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sectionSubtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
  editLinkTarget: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  editLink: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  detailLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.base, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.borderLight },
  detailLabel: { fontSize: 13, color: colors.textSecondary },
  detailValue: { flex: 1, textAlign: 'right', fontSize: 13, color: colors.textPrimary, fontWeight: '700' },
  historySection: { marginBottom: spacing.md },
  historyList: { gap: spacing.sm },
  historyError: { minHeight: 150, justifyContent: 'center' },
  emptyHistory: { alignItems: 'center', marginBottom: 0 },
  emptyTitle: { fontSize: 15, color: colors.textPrimary, fontWeight: '800', marginTop: spacing.sm },
  emptyText: { fontSize: 12, color: colors.textSecondary, marginTop: 3, textAlign: 'center' },
  runCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 0 },
  runIconWrap: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  runCopy: { flex: 1 },
  runDate: { fontSize: 13, color: colors.textPrimary, fontWeight: '800' },
  runSecondary: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  runFailure: { fontSize: 11, color: colors.dangerText, marginTop: 2 },
});
