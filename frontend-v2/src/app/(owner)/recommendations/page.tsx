'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useAcknowledgeRecommendationPresented, useRecommendationActions, useRecommendations } from '@/hooks/useRecommendations';
import { RecommendationCard } from '@/components/recommendations/RecommendationCard';
import { ScheduleRecommendationDialog } from '@/components/recommendations/ScheduleRecommendationDialog';
import { OwnerCard, OwnerState } from '@/components/owner/OwnerUI';
import { OwnerRecommendation } from '@/types/recommendation';
import { notifyOwner } from '@/components/owner/OwnerNotifications';

export default function RecommendationsPage() {
  const { selectedPropertyId, selectedProperty } = useOwnerProperty();
  const propertyId = selectedPropertyId ?? '';
  const query = useRecommendations(propertyId);
  const presented = useAcknowledgeRecommendationPresented(propertyId);
  const actions = useRecommendationActions(propertyId);
  const [selected, setSelected] = React.useState<OwnerRecommendation | null>(null);

  if (!propertyId) return <OwnerState type="empty" title="No property selected" message="Choose an authorized property to view smart suggestions." />;
  const recommendations = (query.data ?? []).filter((item) => item.status === 'GENERATED' || item.status === 'PRESENTED');
  return <div className="mx-auto max-w-[1180px] space-y-6"><header className="flex flex-wrap items-end justify-between gap-4"><div><div className="flex items-center gap-2 text-[var(--owner-primary)]"><Sparkles className="h-5 w-5" aria-hidden="true" /><span className="text-[11px] font-semibold uppercase tracking-[.14em]">Recommended for you</span></div><h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--owner-text)]">Smart suggestions</h1><p className="mt-2 max-w-xl text-sm leading-6 text-[var(--owner-text-muted)]">Small routines that can make your home feel more effortless.</p></div><span className="rounded-full bg-[var(--owner-surface-secondary)] px-3 py-1.5 text-[11px] font-medium text-[var(--owner-text-muted)]">{selectedProperty?.name ?? 'Selected property'}</span></header>{query.isPending ? <div className="grid gap-4 lg:grid-cols-2"><OwnerCard className="h-48 animate-pulse bg-[var(--owner-surface-secondary)]" /><OwnerCard className="h-48 animate-pulse bg-[var(--owner-surface-secondary)]" /></div> : query.isError ? <OwnerState type="error" title="Recommendations are temporarily unavailable" message="Your home controls are still available. Try again when you are ready." onRetry={() => void query.refetch()} /> : recommendations.length === 0 ? <OwnerState type="empty" title="No smart suggestions right now" message="CASAHOST will show useful routine suggestions here when there is enough consistent activity." /> : <div className="grid gap-4 lg:grid-cols-2">{recommendations.map((recommendation) => <RecommendationCard key={recommendation.id} recommendation={recommendation} onPresented={(id) => { presented.mutate(id); }} onAccept={() => setSelected(recommendation)} onDismiss={() => actions.dismiss.mutate(recommendation.id)} accepting={actions.accept.isPending && actions.accept.variables?.recommendationId === recommendation.id} dismissing={actions.dismiss.isPending && actions.dismiss.variables === recommendation.id} />)}</div>}<ScheduleRecommendationDialog recommendation={selected} propertyId={propertyId} timezone={selectedProperty?.timezone} open={Boolean(selected)} loading={actions.accept.isPending} onClose={() => { if (!actions.accept.isPending) setSelected(null); }} onSubmit={(request) => { if (!selected) return; actions.accept.mutate({ recommendationId: selected.id, request }, { onSuccess: () => setSelected(null), onError: () => { setSelected(null); void query.refetch(); notifyOwner({ tone: 'info', title: 'Suggestion updated', message: 'This suggestion is no longer available. Your list has been refreshed.' }); } }); }} /></div>;
}
