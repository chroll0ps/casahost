'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, CalendarDays, CheckCircle2, CircleX, DoorOpen, Download, Home, Search, ShieldAlert, UsersRound } from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { guestAccessApi, formatDate, type AccessDecision } from '@/lib/guest-access/api';
import { StatusDonut } from './GuestAccessCharts';
import { Avatar, DataTable, EmptyPanel, KpiCard, Notice, OwnerCard, OwnerState, PageHeader, Pagination, SelectField, StatusBadge, TableRow } from './GuestAccessPrimitives';

const denialReasons = ['PASS_NOT_YET_ACTIVE', 'PASS_EXPIRED', 'PASS_REVOKED', 'PASS_EXHAUSTED', 'GUEST_ARCHIVED', 'ACCESS_POINT_INACTIVE', 'ACCESS_POINT_NOT_ALLOWED', 'ACCESS_PASS_NOT_FOUND'];

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export function AccessHistoryScreen() {
  const { selectedPropertyId: propertyId, selectedProperty } = useOwnerProperty();
  const [page, setPage] = useState(0);
  const [decision, setDecision] = useState('');
  const [reason, setReason] = useState('');
  const [guestId, setGuestId] = useState('');
  const [pointId, setPointId] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const iso = (value: string) => value ? new Date(value).toISOString() : undefined;
  const resetPage = () => setPage(0);
  const query = useQuery({
    queryKey: ['guest-access', 'attempts', propertyId, page, decision, reason, guestId, pointId, from, to],
    queryFn: () => guestAccessApi.attempts(propertyId!, {
      page,
      limit: 25,
      decision: decision as AccessDecision || undefined,
      denialReason: reason || undefined,
      guestId: guestId ? Number(guestId) : undefined,
      accessPointId: pointId ? Number(pointId) : undefined,
      from: iso(from),
      to: iso(to),
    }),
    enabled: Boolean(propertyId),
  });
  const guests = useQuery({ queryKey: ['guest-access', 'guests', propertyId], queryFn: () => guestAccessApi.guests(propertyId!, { limit: 100 }), enabled: Boolean(propertyId) });
  const points = useQuery({ queryKey: ['guest-access', 'points', propertyId], queryFn: () => guestAccessApi.accessPoints(propertyId!), enabled: Boolean(propertyId) });

  if (!propertyId) return <OwnerState type="empty" title="No property selected" message="Select a property to review access history." />;

  const source = query.data?.content ?? [];
  const propertyName = selectedProperty?.name ?? `Property ${propertyId}`;
  const rows = source.filter((attempt) => `${attempt.guest?.displayName ?? ''} ${attempt.accessPoint?.displayName ?? ''} ${propertyName}`.toLowerCase().includes(search.toLowerCase()));
  const granted = rows.filter((attempt) => attempt.decision === 'GRANTED');
  const denied = rows.filter((attempt) => attempt.decision === 'DENIED');
  const uniqueGuests = new Set(rows.map((attempt) => attempt.guestId).filter(Boolean)).size;
  const pointCounts = rows.reduce((map, attempt) => map.set(attempt.accessPointId, (map.get(attempt.accessPointId) ?? 0) + 1), new Map<number, number>());
  const topPoint = [...pointCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const reasonCounts = denied.reduce((map, attempt) => { const key = attempt.denialReason ?? 'OTHER'; map.set(key, (map.get(key) ?? 0) + 1); return map; }, new Map<string, number>());
  const clearFilters = () => { setSearch(''); setDecision(''); setReason(''); setGuestId(''); setPointId(''); setFrom(''); setTo(''); resetPage(); };

  return <div className="pb-8">
    <PageHeader title="Access History" description="Review granted and denied guest access activity across your property." />
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <KpiCard label="Matching Attempts" value={search ? rows.length : query.data?.totalElements ?? source.length} icon={CalendarDays} />
      <KpiCard label="Granted on Page" value={granted.length} icon={CheckCircle2} tone="green" />
      <KpiCard label="Denied on Page" value={denied.length} icon={CircleX} tone="red" />
      <KpiCard label="Unique Guests on Page" value={uniqueGuests} icon={UsersRound} />
      <KpiCard label="Most Used Door on Page" value={topPoint ? points.data?.find((point) => point.id === topPoint[0])?.displayName ?? `Point ${topPoint[0]}` : '—'} icon={DoorOpen} note={topPoint ? `${topPoint[1]} attempts` : 'No activity'} />
    </div>

    <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_335px]">
      <div>
        <OwnerCard className="rounded-[12px] p-3">
          <div className="grid gap-2 md:grid-cols-[minmax(250px,1.3fr)_minmax(170px,.8fr)_minmax(190px,1fr)]">
            <label className="flex min-h-10 items-center gap-2 rounded-[8px] border border-[#E3E5EE] bg-white px-3"><Search className="h-4 w-4 text-[#666D88]" /><input aria-label="Search visible access history" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search guests, properties..." className="w-full bg-transparent text-[10px] outline-none placeholder:text-[#8B91A8]" /></label>
            <div aria-label={`Property scope: ${propertyName}`} className="flex min-h-10 items-center gap-2 rounded-[8px] border border-[#E3E5EE] bg-[#FAFAFD] px-3 text-[10px] text-[#596079]"><Home className="h-4 w-4 shrink-0 text-[#5148EF]" /><span className="truncate">{propertyName}</span></div>
            <SelectField className="w-full" label="All Guests" value={guestId} onChange={(value) => { resetPage(); setGuestId(value); }} options={(guests.data ?? []).map((guest) => ({ value: String(guest.id), label: guest.displayName }))} />
          </div>
          <div className="mt-2 grid gap-2 md:grid-cols-[1fr_.85fr_1.1fr_1.3fr]">
            <SelectField className="w-full" label="All Access Points" value={pointId} onChange={(value) => { resetPage(); setPointId(value); }} options={(points.data ?? []).map((point) => ({ value: String(point.id), label: point.displayName }))} />
            <SelectField className="w-full" label="All Decisions" value={decision} onChange={(value) => { resetPage(); setDecision(value); }} options={[{ value: 'GRANTED', label: 'Granted' }, { value: 'DENIED', label: 'Denied' }]} />
            <SelectField className="w-full" label="All Denial Reasons" value={reason} onChange={(value) => { resetPage(); setReason(value); }} options={denialReasons.map((value) => ({ value, label: value.replaceAll('_', ' ') }))} />
            <div className="flex min-h-10 items-center overflow-hidden rounded-[8px] border border-[#E3E5EE] bg-white"><label className="relative min-w-0 flex-1 border-r border-[#ECEEF3]"><span className="absolute left-2 top-1 text-[7px] font-semibold uppercase tracking-[.08em] text-[#8A90A7]">From</span><input aria-label="Access history from date" type="datetime-local" value={from} onChange={(event) => { resetPage(); setFrom(event.target.value); }} className="h-10 w-full bg-transparent px-2 pb-0.5 pt-3 text-[8px] text-[#4E5570] outline-none" /></label><label className="relative min-w-0 flex-1"><span className="absolute left-2 top-1 text-[7px] font-semibold uppercase tracking-[.08em] text-[#8A90A7]">To</span><input aria-label="Access history to date" type="datetime-local" value={to} onChange={(event) => { resetPage(); setTo(event.target.value); }} className="h-10 w-full bg-transparent px-2 pb-0.5 pt-3 text-[8px] text-[#4E5570] outline-none" /></label></div>
          </div>
          <div className="mt-2 flex justify-end"><button type="button" onClick={clearFilters} className="text-[9px] font-semibold text-[#6863DE] hover:text-[#443BD8]">Clear all filters</button></div>
        </OwnerCard>

        <OwnerCard className="mt-3 rounded-[12px] p-3">
          {query.isLoading ? <OwnerState type="loading" title="Loading access history" /> : query.error ? <Notice>Access history unavailable. {errorText(query.error)}</Notice> : <>
            <DataTable minWidth={900} template=".85fr 1.15fr 1fr 1fr .72fr 1fr .65fr .9fr .22fr" headers={['Time', 'Guest', 'Property', 'Access Point', 'Decision', 'Denial Reason', 'Pass', 'Physical Outcome', '']}>
              <>{rows.length ? rows.map((attempt) => <TableRow key={attempt.id} columns={9} template=".85fr 1.15fr 1fr 1fr .72fr 1fr .65fr .9fr .22fr"><span className="text-[9px]">{formatDate(attempt.attemptedAt, true)}</span><div className="flex min-w-0 items-center gap-2"><Avatar name={attempt.guest?.displayName ?? 'Unknown'} size="sm" /><span className="truncate text-[10px] font-medium">{attempt.guest?.displayName ?? 'Unknown guest'}</span></div><span className="truncate text-[9px]">{propertyName}</span><span className="truncate text-[10px]">{attempt.accessPoint?.displayName ?? `Point ${attempt.accessPointId}`}</span><StatusBadge status={attempt.decision} /><span className="truncate text-[9px] text-[#636A83]">{attempt.denialReason?.replaceAll('_', ' ') ?? '—'}</span><span className="text-[9px]">{attempt.accessPassId ? `#${attempt.accessPassId}` : '—'}</span><StatusBadge status={attempt.physicalOutcome ?? 'NOT_ATTEMPTED'} /><span>•••</span></TableRow>) : <EmptyPanel icon={Activity} title="No matching attempts" message="Change filters or wait for the next authorization." />}</>
            </DataTable>
            <Pagination page={query.data?.number ?? page} totalPages={query.data?.totalPages ?? 1} onChange={setPage} />
          </>}
        </OwnerCard>
      </div>

      <aside className="space-y-3">
        <OwnerCard className="rounded-[12px] p-4"><h2 className="text-sm font-semibold">Access Decision Breakdown</h2><StatusDonut center={rows.length} label="Visible Attempts" items={[{ name: 'Granted', value: granted.length, color: '#08B968' }, { name: 'Denied', value: denied.length, color: '#FF5B69' }]} /></OwnerCard>
        <OwnerCard className="rounded-[12px] p-4"><h2 className="text-sm font-semibold">Top Denial Reasons</h2><div className="mt-3">{[...reasonCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key, value], index) => <div key={key} className="flex items-center gap-2 border-b border-[#ECEEF3] py-2.5 last:border-0"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#F4F4F8] text-[9px]">{index + 1}</span><span className="min-w-0 flex-1 truncate text-[9px]">{key.replaceAll('_', ' ')}</span><b className="text-[10px]">{value}</b></div>)}{!reasonCounts.size ? <p className="py-4 text-center text-[10px] text-[#8B90A5]">No denial reasons.</p> : null}</div></OwnerCard>
        <OwnerCard className="rounded-[12px] p-4"><h2 className="text-sm font-semibold">Recent Alerts</h2>{denied.slice(0, 3).map((attempt) => <div key={attempt.id} className="mt-2 flex gap-2 border-b border-[#ECEEF3] pb-2 last:border-0"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FFECEF] text-[#E92B43]"><ShieldAlert className="h-3.5 w-3.5" /></span><div><b className="block text-[9px]">Access denied</b><small className="text-[9px] text-[#858BA2]">{attempt.denialReason?.replaceAll('_', ' ')}</small></div></div>)}</OwnerCard>
        <OwnerCard className="rounded-[12px] p-4"><h2 className="text-sm font-semibold">Export & Reports</h2><button disabled className="mt-3 flex w-full items-center justify-center gap-2 rounded-[8px] border border-[#DAD7FF] py-2.5 text-[10px] font-semibold text-[#5148EF] opacity-50"><Download className="h-4 w-4" />Export unavailable</button></OwnerCard>
      </aside>
    </div>
  </div>;
}
