import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View, ViewToken } from 'react-native';
import { CalendarClock, ChevronDown, Lightbulb, X } from 'lucide-react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { CasaButton, CasaCard, CasaEmptyState, CasaErrorState, CasaHeader, CasaScreen, CasaSkeleton, colors, spacing, typography } from '../../design-system';
import { useAppStore, resolveEffectivePropertyId } from '../../state/app-store';
import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerScenes } from '../../hooks/useScenes';
import { useOwnerRecommendations, useRecommendationActions } from '../../hooks/useRecommendations';
import { OwnerRecommendation, RecommendationScheduleRequest } from '../../types/recommendation';
import { RootStackParamList } from '../../navigation/types';

function formatTime(value?: string | null): string {
  if (!value) return 'this time';
  const [hours, minutes] = value.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, hours, minutes));
}

function actionLabel(recommendation: OwnerRecommendation): string {
  const value = `${recommendation.normalizedAction ?? ''} ${recommendation.normalizedValue ?? ''}`.toUpperCase();
  if (value.includes('OFF')) return 'turn off';
  if (value.includes('ON')) return 'turn on';
  if (value.includes('CLOSE')) return 'close';
  if (value.includes('OPEN')) return 'open';
  return 'use';
}

function explanation(recommendation: OwnerRecommendation): string {
  const days = recommendation.explanation?.observed_on_n_days;
  const base = `You often ${actionLabel(recommendation)} this around ${formatTime(recommendation.suggestedLocalTime)}`;
  return typeof days === 'number' && days > 0 ? `${base} across ${days} days.` : `${base}.`;
}

function today(): string { return new Date().toISOString().slice(0, 10); }

export function RecommendationCard({ item, onAccept, onDismiss, accepting, dismissing }: { item: OwnerRecommendation; onAccept: () => void; onDismiss: () => void; accepting: boolean; dismissing: boolean }) {
  const actionable = item.status === 'GENERATED' || item.status === 'PRESENTED';
  return <CasaCard padding="relaxed" testID={`recommendation-${item.id}`} accessibilityLabel="Smart suggestion"><View style={styles.cardHeader}><View style={styles.iconCircle}><Lightbulb size={21} color={colors.primary} /></View><View style={styles.cardCopy}><Text style={styles.eyebrow}>SMART SUGGESTION</Text><Text style={styles.cardTitle}>Make a routine effortless</Text><Text style={styles.cardDescription}>{explanation(item)}</Text>{item.suggestedLocalTime ? <View style={styles.localTime}><CalendarClock size={14} color={colors.textSecondary} /><Text style={styles.localTimeText}>Local time · {formatTime(item.suggestedLocalTime)}</Text></View> : null}</View></View>{actionable ? <View style={styles.cardActions}><CasaButton label="Create schedule" onPress={onAccept} loading={accepting} disabled={dismissing} size="base" style={styles.primaryButton} /><CasaButton label="Not interested" onPress={onDismiss} disabled={accepting || dismissing} variant="ghost" size="sm" /> </View> : <Text style={styles.inactiveText}>This suggestion is no longer active.</Text>}</CasaCard>;
}

function ScheduleHandoff({ recommendation, propertyId, timezone, open, loading, onClose, onSubmit }: { recommendation: OwnerRecommendation | null; propertyId: number; timezone?: string; open: boolean; loading: boolean; onClose: () => void; onSubmit: (request: RecommendationScheduleRequest) => void }) {
  const scenesQuery = useOwnerScenes(open ? propertyId : null);
  const [sceneId, setSceneId] = useState<number | null>(null);
  const [name, setName] = useState('Suggested routine');
  const [recurrence, setRecurrence] = useState<RecommendationScheduleRequest['recurrenceType']>('DAILY');
  const [startDate, setStartDate] = useState(today());
  const [time, setTime] = useState(recommendation?.suggestedLocalTime?.slice(0, 5) ?? '19:00');
  const [showScenes, setShowScenes] = useState(false);
  const [showRecurrence, setShowRecurrence] = useState(false);
  if (!open || !recommendation) return null;
  const scenes = scenesQuery.data ?? [];
  const canSubmit = Boolean(sceneId && name.trim() && timezone && time && startDate && !loading);
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><Pressable style={styles.modalOverlay} onPress={onClose}><Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}><CasaHeader variant="modal" title="Create schedule" onClose={onClose} /><Text style={styles.modalTitle}>Make this routine effortless</Text><Text style={styles.modalSubtitle}>Choose the scene your home should run at the suggested local time.</Text>{scenesQuery.isLoading ? <CasaSkeleton height={48} style={styles.modalSkeleton} /> : scenesQuery.isError ? <CasaErrorState title="Scenes unavailable" message="Your scene library is temporarily unavailable." onRetry={() => void scenesQuery.refetch()} retryLabel="Retry" /> : scenes.length === 0 ? <CasaEmptyState title="Create a scene first" description="Schedules run an existing scene. Add one to your scene library before continuing." /> : <View><Text style={styles.fieldLabel}>Scene</Text><Pressable style={styles.select} onPress={() => setShowScenes((value) => !value)} accessibilityRole="button" accessibilityLabel="Choose schedule scene"><Text style={styles.selectText}>{scenes.find((scene) => scene.id === sceneId)?.name ?? 'Choose an active scene'}</Text><ChevronDown size={18} color={colors.textSecondary} /></Pressable>{showScenes ? <View style={styles.options}>{scenes.map((scene) => <Pressable key={scene.id} style={styles.option} onPress={() => { setSceneId(scene.id); setShowScenes(false); }}><Text style={styles.optionText}>{scene.name}</Text></Pressable>)}</View> : null}<Text style={styles.fieldLabel}>Schedule name</Text><TextInput style={styles.input} value={name} onChangeText={setName} maxLength={120} accessibilityLabel="Schedule name" /><View style={styles.row}><View style={styles.half}><Text style={styles.fieldLabel}>Local time</Text><TextInput style={styles.input} value={time} onChangeText={setTime} placeholder="19:00" accessibilityLabel="Local time" /><Text style={styles.helper}>Property timezone: {timezone ?? 'not configured'}</Text></View><View style={styles.half}><Text style={styles.fieldLabel}>Starts</Text><TextInput style={styles.input} value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" accessibilityLabel="Schedule start date" /></View></View><Text style={styles.fieldLabel}>Repeats</Text><Pressable style={styles.select} onPress={() => setShowRecurrence(!showRecurrence)} accessibilityRole="button" accessibilityLabel="Choose recurrence"><Text style={styles.selectText}>{recurrence === 'DAILY' ? 'Every day' : recurrence === 'WEEKDAYS' ? 'Weekdays' : recurrence === 'WEEKENDS' ? 'Weekends' : 'Once'}</Text><ChevronDown size={18} color={colors.textSecondary} /></Pressable>{showRecurrence ? <View style={styles.options}>{(['DAILY', 'WEEKDAYS', 'WEEKENDS', 'ONCE'] as const).map((value) => <Pressable key={value} style={styles.option} onPress={() => { setRecurrence(value); setShowRecurrence(false); }}><Text style={styles.optionText}>{value === 'DAILY' ? 'Every day' : value === 'WEEKDAYS' ? 'Weekdays' : value === 'WEEKENDS' ? 'Weekends' : 'Once'}</Text></Pressable>)}</View> : null}<CasaButton label="Create schedule" onPress={() => sceneId && onSubmit({ sceneId, name: name.trim(), timezone: timezone!, recurrenceType: recurrence, localTime: time, startDate })} loading={loading} disabled={!canSubmit} style={styles.modalButton} /></View>}</Pressable></Pressable></Modal>;
}

export const RecommendationsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const selected = useAppStore((state) => state.selectedPropertyId);
  const propertiesQuery = useOwnerProperties();
  const propertyId = resolveEffectivePropertyId(selected, propertiesQuery.data) ?? null;
  const property = propertiesQuery.data?.find((item) => item.id === propertyId);
  const query = useOwnerRecommendations(propertyId);
  const actions = useRecommendationActions(propertyId);
  const [selectedRecommendation, setSelectedRecommendation] = useState<OwnerRecommendation | null>(null);
  const refetchRecommendations = query.refetch;
  useFocusEffect(React.useCallback(() => { if (propertyId) void refetchRecommendations(); }, [propertyId, refetchRecommendations]));
  const items = useMemo(() => (query.data ?? []).filter((item) => item.status === 'GENERATED' || item.status === 'PRESENTED'), [query.data]);
  const viewabilityConfig = React.useMemo(() => ({ itemVisiblePercentThreshold: 50, minimumViewTime: 250 }), []);
  const onViewableItemsChanged = React.useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    viewableItems.forEach(({ item }) => {
      const recommendation = item as OwnerRecommendation | undefined;
      if (recommendation?.id && recommendation.status === 'GENERATED') actions.presented.mutate(recommendation.id);
    });
  }, [actions.presented]);
  return <CasaScreen floatingNavigation="visible" contentContainerStyle={styles.screen}><CasaHeader title="Smart suggestions" subtitle="RECOMMENDED FOR YOU" rightAction={<Pressable onPress={() => navigation.navigate('Main', { screen: 'Home' })} accessibilityRole="button" accessibilityLabel="Close suggestions"><X size={20} color={colors.textPrimary} /></Pressable>} />{!propertyId ? <CasaEmptyState title="No property selected" description="Choose an authorized property to view smart suggestions." /> : query.isLoading ? <View><CasaSkeleton height={160} style={styles.loadingCard} /><CasaSkeleton height={160} style={styles.loadingCard} /></View> : query.isError ? <CasaErrorState title="Recommendations unavailable" message="Your home controls remain available. Try again when you are ready." onRetry={() => void refetchRecommendations()} /> : items.length === 0 ? <CasaEmptyState title="No smart suggestions right now" description="CASAHOST will show useful routine suggestions here when there is enough consistent activity." icon={<Lightbulb size={28} color={colors.textSecondary} />} /> : <FlatList data={items} keyExtractor={(item) => String(item.id)} style={styles.recommendationList} contentContainerStyle={styles.recommendationListContent} showsVerticalScrollIndicator={false} viewabilityConfig={viewabilityConfig} onViewableItemsChanged={onViewableItemsChanged} renderItem={({ item }) => <RecommendationCard item={item} onAccept={() => setSelectedRecommendation(item)} onDismiss={() => actions.dismiss.mutate(item.id)} accepting={actions.accept.isPending && actions.accept.variables?.recommendationId === item.id} dismissing={actions.dismiss.isPending && actions.dismiss.variables === item.id} />} />}{selectedRecommendation && propertyId ? <ScheduleHandoff key={selectedRecommendation.id} recommendation={selectedRecommendation} propertyId={propertyId} timezone={property?.timezone} open loading={actions.accept.isPending} onClose={() => { if (!actions.accept.isPending) setSelectedRecommendation(null); }} onSubmit={(request) => actions.accept.mutate({ recommendationId: selectedRecommendation.id, request }, { onSuccess: () => setSelectedRecommendation(null), onError: () => { setSelectedRecommendation(null); void refetchRecommendations(); } })} /> : null}</CasaScreen>;
};

const styles = StyleSheet.create({ screen: { paddingHorizontal: 0 }, recommendationList: { flex: 1 }, recommendationListContent: { paddingBottom: spacing.base }, cardHeader: { flexDirection: 'row', gap: spacing.base }, iconCircle: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, cardCopy: { flex: 1 }, eyebrow: { ...typography.caption, color: colors.primary, letterSpacing: 1 }, cardTitle: { ...typography.cardHeading, color: colors.textPrimary, marginTop: 5 }, cardDescription: { ...typography.secondary, color: colors.textSecondary, lineHeight: 21, marginTop: 8 }, localTime: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10 }, localTimeText: { ...typography.caption, color: colors.textSecondary }, cardActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.base }, primaryButton: { flex: 1 }, inactiveText: { ...typography.caption, color: colors.success, marginTop: spacing.base }, loadingCard: { marginVertical: spacing.sm }, modalOverlay: { flex: 1, backgroundColor: 'rgba(20,22,42,.35)', justifyContent: 'flex-end' }, modalCard: { backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 26, paddingHorizontal: spacing.screenHorizontal, maxHeight: '92%' }, modalTitle: { ...typography.screenHeading, color: colors.textPrimary, marginTop: spacing.sm }, modalSubtitle: { ...typography.secondary, color: colors.textSecondary, marginTop: 6, marginBottom: spacing.base }, modalSkeleton: { marginVertical: spacing.base }, fieldLabel: { ...typography.caption, color: colors.textPrimary, fontWeight: '600', marginTop: spacing.sm, marginBottom: 6 }, select: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface }, selectText: { ...typography.secondary, color: colors.textPrimary }, input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, color: colors.textPrimary, backgroundColor: colors.surface }, row: { flexDirection: 'row', gap: spacing.sm }, half: { flex: 1 }, helper: { ...typography.caption, color: colors.textSecondary, marginTop: 5 }, options: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, marginTop: 4, backgroundColor: colors.surface }, option: { padding: 12 }, optionText: { ...typography.secondary, color: colors.textPrimary }, modalButton: { marginTop: spacing.lg } });
