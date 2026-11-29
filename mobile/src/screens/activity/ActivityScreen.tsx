import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ImageBackground, RefreshControl, ScrollView, SectionList,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Activity, CalendarDays, Clock3, Home, MapPin, RefreshCw, Sparkles, Zap } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { CasaHeaderAction, CasaScreenHeader } from '../../components/navigation/CasaScreenHeader';
import { CasaBottomNavigation, CasaEmptyState, CasaErrorState, CasaSkeleton, colors, typography } from '../../design-system';
import { useOwnerActivityFeed } from '../../hooks/useActivity';
import { useOwnerProperties } from '../../hooks/useProperties';
import { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { ActivityFeedCategory } from '../../services/activity-service';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { OwnerActivitySummaryResponse } from '../../types/activity';
import {
  ACTIVITY_FILTERS, activityDaySections, activityDirectoryTime, directoryOriginLabel, directoryOutcomeLabel,
} from '../../utils/activity-directory';

const outcomeColors = {
  COMPLETED: { ink: '#087E44', fill: '#EAF8F0' },
  RUNNING: { ink: '#2561A8', fill: '#EDF4FF' },
  PARTIAL: { ink: '#A86300', fill: '#FFF4E4' },
  FAILED: { ink: '#C62E37', fill: '#FFF0F0' },
  SKIPPED: { ink: '#626976', fill: '#F0F1F3' },
};
const categoryIcons = { DEVICE: Home, SCENE: Sparkles, AUTOMATION: Zap, SCHEDULE: Clock3 };
const emptyCopy: Record<ActivityFeedCategory, string> = {
  ALL: 'No activity yet', DEVICE: 'No device activity yet', SCENE: 'No Scene activity yet',
  AUTOMATION: 'No Automation activity yet', SCHEDULE: 'No Schedule activity yet',
};

export const ActivityDirectoryCard = memo(function ActivityDirectoryCard({ item, onPress }: { item: OwnerActivitySummaryResponse; onPress?: () => void }) {
  const tone = outcomeColors[item.outcome];
  const Icon = categoryIcons[item.category];
  const outcome = directoryOutcomeLabel(item);
  const origin = directoryOriginLabel(item);
  const context = item.contextLabel || item.relatedResourceName;
  const time = activityDirectoryTime(item.occurredAt);
  return (
    <TouchableOpacity
      testID={`activity-card-${item.activityKey}`}
      style={styles.card}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.82}
      accessibilityRole={onPress ? 'button' : undefined}
      accessible
      accessibilityLabel={[item.title, item.summary, origin, context, outcome,
        item.occurredAt ? new Date(item.occurredAt).toLocaleString() : 'Time unavailable'].filter(Boolean).join(', ')}
    >
      <View style={[styles.iconHolder, { backgroundColor: tone.fill }]}>
        <Icon size={23} color={tone.ink} strokeWidth={1.8} />
      </View>
      <View style={styles.cardCopy}>
        <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
        {item.summary ? <Text style={styles.summary} numberOfLines={2}>{item.summary}</Text> : null}
        <Text style={styles.origin} numberOfLines={1}>{origin}</Text>
        {context ? <Text style={styles.context} numberOfLines={1}>{context}</Text> : null}
        <View style={styles.cardFooter}>
          <View style={styles.timeRow}><CalendarDays size={12} color="#727885" strokeWidth={1.7} /><Text style={styles.time}>{time}</Text></View>
          <View style={[styles.outcome, { backgroundColor: tone.fill }]}>
            <Text style={[styles.outcomeText, { color: tone.ink }]}>{outcome}</Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
});

function TimelineSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <View testID={compact ? 'activity-loading-more' : 'activity-skeleton'} accessibilityLabel="Loading activity" style={styles.skeletonGroup}>
      {!compact && <CasaSkeleton width={76} height={11} style={styles.skeletonHeading} />}
      {Array.from({ length: compact ? 1 : 3 }, (_, index) => (
        <View key={index} style={styles.card}>
          <CasaSkeleton width={44} circle />
          <View style={styles.cardCopy}>
            <CasaSkeleton width="75%" height={15} />
            <CasaSkeleton width="90%" height={11} style={styles.skeletonLine} />
            <CasaSkeleton width="58%" height={11} style={styles.skeletonLine} />
            <View style={styles.cardFooter}><CasaSkeleton width={60} height={11} /><CasaSkeleton width={66} height={20} /></View>
          </View>
        </View>
      ))}
    </View>
  );
}

export function ActivityScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const propertiesQuery = useOwnerProperties();
  const propertyId = resolveEffectivePropertyId(selectedPropertyId, propertiesQuery.data);
  const property = propertiesQuery.data?.find((item) => item.id === propertyId);
  const [category, setCategory] = useState<ActivityFeedCategory>('ALL');
  const query = useOwnerActivityFeed(propertyId, category);
  const sections = useMemo(() => activityDaySections(query.data?.pages, propertyId), [query.data, propertyId]);
  const scope = `${propertyId ?? 'none'}:${category}`;
  const pendingPages = useRef(new Set<string>());
  const [refreshingScope, setRefreshingScope] = useState<string | null>(null);
  const hasRows = sections.length > 0;

  const loadMore = useCallback(async () => {
    if (!propertyId || !query.hasNextPage || query.isFetching || pendingPages.current.has(scope)) return;
    pendingPages.current.add(scope);
    try { await query.fetchNextPage(); } finally { pendingPages.current.delete(scope); }
  }, [propertyId, query, scope]);

  const refresh = useCallback(async () => {
    if (refreshingScope === scope) return;
    setRefreshingScope(scope);
    try { await (propertyId ? query.refetch() : propertiesQuery.refetch()); }
    finally { setRefreshingScope((current) => current === scope ? null : current); }
  }, [propertiesQuery, propertyId, query, refreshingScope, scope]);

  const header = (
    <View>
      <ImageBackground
        source={require('../../../assets/scene-hero-interior.png')}
        style={styles.hero}
        imageStyle={styles.heroImage}
        accessible={false}
      >
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
          <Defs><LinearGradient id="activityHero" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#D63F08" stopOpacity="0.97" /><Stop offset="0.6" stopColor="#C84E17" stopOpacity="0.45" /><Stop offset="1" stopColor="#32190B" stopOpacity="0.08" /></LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#activityHero)" />
        </Svg>
        <View style={styles.heroCopy}>
          <View style={styles.heroIcon}><Activity color="#E64C11" size={24} strokeWidth={1.7} /></View>
          <Text style={styles.heroTitle}>Activity</Text>
          <Text style={styles.heroSubtitle}>A clear history of what{ '\n' }happened in your home</Text>
        </View>
      </ImageBackground>
      {property ? (
        <View style={styles.propertyStrip}>
          <View style={styles.propertyIcon}><MapPin size={17} color="#D85722" /></View>
          <View style={styles.propertyCopy}><Text style={styles.propertyEyebrow}>YOUR PROPERTY</Text><Text numberOfLines={1} style={styles.propertyName}>{property.name}</Text></View>
          <Text style={styles.historyLabel}>History</Text>
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.filterScroll}>
        {ACTIVITY_FILTERS.map((filter) => (
          <TouchableOpacity
            key={filter.value} accessibilityRole="tab" accessibilityLabel={`${filter.label} activity`}
            accessibilityState={{ selected: category === filter.value }} activeOpacity={0.8}
            style={[styles.filter, category === filter.value && styles.filterSelected]}
            onPress={() => setCategory(filter.value)}
          ><Text style={[styles.filterLabel, category === filter.value && styles.filterLabelSelected]}>{filter.label}</Text></TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  let empty: React.ReactElement;
  if (propertiesQuery.isPending || (propertyId && query.isPending)) {
    empty = <TimelineSkeleton />;
  } else if (propertiesQuery.isError || (propertyId && query.isError)) {
    empty = <CasaErrorState title="Activity couldn't be loaded." message="Please try again in a moment." onRetry={() => void refresh()} retryLabel="Try Again" />;
  } else if (!propertyId) {
    empty = <CasaEmptyState title="Choose a property" description="Return home to choose the property whose activity you want to see." icon={<Home size={28} color={colors.primary} />} />;
  } else {
    empty = <CasaEmptyState title={emptyCopy[category]} description="Your smart-home activity will appear here." icon={<Activity size={28} color={colors.primary} />} />;
  }

  const footer = hasRows && query.isFetchNextPageError ? (
    <View style={styles.pageFeedback}><Text style={styles.pageFeedbackText}>More activity couldn&apos;t be loaded.</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Try loading more activity again" onPress={() => void loadMore()} style={styles.retry}><Text style={styles.retryText}>Try Again</Text></TouchableOpacity></View>
  ) : hasRows && query.isRefetchError ? (
    <View style={styles.pageFeedback}><Text style={styles.pageFeedbackText}>Activity couldn&apos;t be refreshed.</Text><TouchableOpacity accessibilityRole="button" onPress={() => void refresh()} style={styles.retry}><Text style={styles.retryText}>Try Again</Text></TouchableOpacity></View>
  ) : query.isFetchingNextPage ? <TimelineSkeleton compact /> : null;

  return (
    <View style={styles.screen}>
      <CasaScreenHeader title="Activity" onBack={() => navigation.goBack()} right={
        <CasaHeaderAction accessibilityLabel="Refresh activity" disabled={query.isFetching || propertiesQuery.isFetching} onPress={() => void refresh()}><RefreshCw size={19} color="#17191D" /></CasaHeaderAction>
      } />
      <SectionList
        key={scope} testID="activity-timeline" sections={sections} keyExtractor={(item) => item.activityKey}
        renderItem={({ item }) => <ActivityDirectoryCard item={item} onPress={propertyId && item.activityKey && (item.propertyId == null || item.propertyId === propertyId) ? () => navigation.navigate('ActivityDetails', { propertyId, activityKey: item.activityKey }) : undefined} />}
        renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={styles.dayHeader}>{section.title}</Text>}
        stickySectionHeadersEnabled={false} ListHeaderComponent={header} ListEmptyComponent={empty}
        ListFooterComponent={footer} showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 112 }]}
        onEndReached={() => { if (!query.isFetchNextPageError) void loadMore(); }} onEndReachedThreshold={0.4}
        initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7}
        refreshControl={<RefreshControl refreshing={refreshingScope === scope} onRefresh={() => void refresh()} tintColor={colors.primary} colors={[colors.primary]} />}
      />
      <CasaBottomNavigation activeKey="Home" onSelect={(key) => navigation.navigate('Main', { screen: key as keyof MainTabParamList })} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F7F8' },
  listContent: { paddingHorizontal: 20, flexGrow: 1 },
  hero: { minHeight: 148, borderRadius: 19, overflow: 'hidden', justifyContent: 'center' },
  heroImage: { borderRadius: 19 },
  heroCopy: { padding: 15, gap: 6 },
  heroIcon: { width: 43, height: 43, borderRadius: 23, backgroundColor: '#FFF9F4', alignItems: 'center', justifyContent: 'center', marginBottom: 3 },
  heroTitle: { ...typography.sectionHeading, fontSize: 20, color: '#FFFFFF' },
  heroSubtitle: { ...typography.secondary, color: '#FFFFFF', lineHeight: 18 },
  propertyStrip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, backgroundColor: 'rgba(255,255,255,0.88)', borderRadius: 19, borderWidth: 1, borderColor: '#FFFFFF', marginTop: 10, gap: 10 },
  propertyIcon: { width: 31, height: 31, borderRadius: 16, backgroundColor: '#FFF3EA', alignItems: 'center', justifyContent: 'center' },
  propertyCopy: { flex: 1, gap: 2 },
  propertyEyebrow: { ...typography.caption, fontSize: 9, letterSpacing: 1.2, color: '#727885' },
  propertyName: { ...typography.bodyMedium, fontSize: 13, color: '#242832' },
  historyLabel: { ...typography.caption, color: '#737885' },
  filterScroll: { marginTop: 11, marginBottom: 4, flexGrow: 0 },
  filters: { padding: 4, backgroundColor: 'rgba(255,255,255,0.82)', borderRadius: 25, gap: 2 },
  filter: { minHeight: 42, minWidth: 49, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 22 },
  filterSelected: { backgroundColor: '#E94E13', shadowColor: '#CC450C', shadowOpacity: 0.16, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  filterLabel: { ...typography.chip, color: '#252831', fontWeight: '500' },
  filterLabelSelected: { color: '#FFFFFF', fontWeight: '600' },
  dayHeader: { ...typography.caption, fontSize: 10, color: '#717784', letterSpacing: 1.3, textTransform: 'uppercase', marginTop: 17, marginBottom: 9, paddingLeft: 3 },
  card: { flexDirection: 'row', padding: 12, gap: 11, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 18, borderWidth: 1, borderColor: '#FFFFFF', marginBottom: 7, shadowColor: '#A3A8B0', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.035, shadowRadius: 9, elevation: 1 },
  iconHolder: { width: 42, height: 42, borderRadius: 23, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  cardCopy: { flex: 1, minWidth: 0 },
  cardTitle: { ...typography.cardHeading, fontSize: 14, lineHeight: 19, color: '#17191D' },
  summary: { ...typography.secondary, fontSize: 12, lineHeight: 17, color: '#5D6370', marginTop: 2 },
  origin: { ...typography.caption, color: '#777D88', marginTop: 5, fontWeight: '400' },
  context: { ...typography.caption, color: '#777D88', fontWeight: '400', marginTop: 2 },
  cardFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 7 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  time: { ...typography.caption, color: '#727885', fontWeight: '400' },
  outcome: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 },
  outcomeText: { ...typography.caption, fontSize: 10, lineHeight: 14, fontWeight: '500' },
  skeletonGroup: { paddingTop: 8 },
  skeletonHeading: { marginVertical: 14 },
  skeletonLine: { marginTop: 9 },
  pageFeedback: { alignItems: 'center', paddingVertical: 18, gap: 8 },
  pageFeedbackText: { ...typography.secondary, color: '#717784' },
  retry: { minHeight: 44, paddingHorizontal: 20, justifyContent: 'center', borderRadius: 22, backgroundColor: '#FFF0E8' },
  retryText: { ...typography.chip, color: '#B84410' },
});
