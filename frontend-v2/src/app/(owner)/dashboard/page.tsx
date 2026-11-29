'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Ban, CalendarDays, ChartNoAxesCombined, ChevronRight, Clock3, Cpu, DoorOpen, FileText, Fingerprint, House, KeyRound, LockKeyhole, Server, ShieldCheck, Sparkles, UserRoundPlus, Users, Wrench, type LucideIcon } from 'lucide-react';
import { useRoomsByProperty } from '@/hooks/useRooms';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { OwnerCard, PropertyImage } from '@/components/owner/OwnerUI';
import { guestAccessApi } from '@/lib/guest-access/api';
import { summarizeAccessPasses } from '@/components/owner/dashboardSummary';
import { StatusDonut } from '@/components/guest-access/GuestAccessCharts';
import { accessActivityWindow, buildDailyAccessActivity, DashboardAccessTrend } from '@/components/owner/DashboardAccessTrend';
import styles from '@/components/owner/Dashboard.module.css';

function PanelHeader({ title, href, badge }: { title: string; href?: string; badge?: string }) {
  return <div className={styles.panelHeader}><div className="flex items-center gap-2"><h2>{title}</h2>{badge ? <span className={styles.subtleBadge}>{badge}</span> : null}</div>{href ? <Link href={href}>View all</Link> : null}</div>;
}
function Unavailable({ title, description, icon: Icon = ChartNoAxesCombined }: { title: string; description: string; icon?: LucideIcon }) {
  return <div className={styles.unavailable}><Icon aria-hidden="true" /><strong>{title}</strong><p>{description}</p></div>;
}
function Metric({ label, value, detail, icon: Icon, loading }: { label: string; value: React.ReactNode; detail: string; icon: LucideIcon; loading?: boolean }) {
  return <OwnerCard className={styles.metric}><span className={styles.metricIcon}><Icon aria-hidden="true" /></span><div className="min-w-0"><h2>{label}</h2>{loading ? <span aria-label="Loading metric" className={`${styles.skeleton} mt-1 block h-7 w-12`} /> : <strong>{value}</strong>}<p>{detail}</p></div></OwnerCard>;
}

export default function DashboardPage() {
  const { houses, selectedProperty, selectedPropertyId, isLoading: propertiesLoading, error: propertiesError, refetch } = useOwnerProperty();
  const context = useAuthStore((state) => state.context);
  const propertyId = propertiesError ? '' : selectedPropertyId ?? '';
  const roomsQuery = useRoomsByProperty(propertyId);
  const devicesQuery = useDevicesByProperty(propertyId);
  const accessAllowed = Boolean(propertyId) && !context.permissions.some((claim) => claim.capability === 'canManageGuestAccess' && claim.effect === 'DENY' && (!claim.resourceId || claim.resourceId === propertyId));
  const [now] = React.useState(() => Date.now());
  const accessWindow = accessActivityWindow(now);
  const passesQuery = useQuery({ queryKey: ['owner-dashboard', 'passes', propertyId], queryFn: () => guestAccessApi.passes(propertyId, 100), enabled: accessAllowed });
  const attemptsQuery = useQuery({ queryKey: ['owner-dashboard', 'attempts', propertyId, accessWindow.from, accessWindow.to], queryFn: () => guestAccessApi.attempts(propertyId, { page: 0, limit: 100, from: accessWindow.from, to: accessWindow.to }), enabled: accessAllowed });
  const rooms = roomsQuery.isError ? [] : roomsQuery.data ?? [];
  const devices = devicesQuery.isError ? [] : devicesQuery.data ?? [];
  const access = summarizeAccessPasses(passesQuery.isError ? [] : passesQuery.data ?? [], now);
  const hasAccess = accessAllowed && passesQuery.isSuccess;
  const returnedPasses = passesQuery.isSuccess ? passesQuery.data ?? [] : [];
  const stableActivePasses = Math.max(0, access.active - access.expiresSoon);
  const otherPasses = Math.max(0, returnedPasses.length - stableActivePasses - access.expiresSoon - access.revoked);
  const hasAttempts = accessAllowed && attemptsQuery.isSuccess;
  const gateways = devices.filter((device) => device.type === 'gateway');
  const gatewaysOnline = gateways.filter((device) => device.status === 'online').length;
  const online = devices.filter((device) => device.status === 'online').length;
  const offline = devices.filter((device) => device.status !== 'online' && device.permissions?.canView !== false).length;
  const attempts = attemptsQuery.isError ? [] : attemptsQuery.data?.content ?? [];
  const attemptsTotal = attemptsQuery.data?.totalElements ?? attempts.length;
  const accessActivity = buildDailyAccessActivity(attempts, now);
  const loadedProperties = propertiesError ? [] : houses;
  const date = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(now);
  const propertyContext = selectedProperty?.name ?? 'No property selected';

  return <div className={styles.dashboard}>
    <div className={styles.primary}>
      <header className={styles.header}><div><h1>Owner Command Center<Sparkles aria-hidden="true" /></h1><p>A unified overview of your homes, guests, and operations.</p></div><div className={styles.date}>{date}<small>A more effortless tomorrow.</small></div></header>
      {propertiesError && <div role="alert" className={styles.error}>Your properties could not be loaded. <button type="button" className="underline" onClick={() => { void refetch(); }}>Try again</button></div>}
      <section className={styles.hero} aria-label="Portfolio overview"><img className={styles.heroImage} src={selectedProperty?.imageUrl || '/images/villa-hero.png'} alt={selectedProperty?.imageUrl ? selectedProperty.name : ''} /><div className={styles.heroVeil} />{!selectedProperty?.imageUrl && <span className={styles.artLabel}>Casahost illustration</span>}<div className={styles.heroCopy}><h2>Manage every<br />property with clarity.</h2><p>Everything you need to keep your homes running beautifully, all in one place.</p><Link href="/properties" className="owner-button owner-button-primary">Open portfolio<ArrowRight size={16} /></Link></div><span className={styles.heroTag}>Extraordinary stays.<br />Happier owners.</span></section>
      <section className={styles.metrics} aria-label="Property metrics">
        <Metric label="Managed Properties" value={propertiesError ? '—' : loadedProperties.length} detail={propertiesError ? 'Currently unavailable' : 'Authorized portfolio'} icon={House} loading={propertiesLoading} />
        <Metric label="Active Guests" value={hasAccess ? access.activeGuests : '—'} detail={hasAccess ? 'Unique guests with active passes¹' : propertyId ? 'Access data unavailable' : 'No property selected'} icon={Users} loading={accessAllowed && passesQuery.isPending} />
        <Metric label="Smart Boxes Online" value={propertyId && devicesQuery.isSuccess ? gatewaysOnline : '—'} detail={propertyId && devicesQuery.isSuccess ? `${gatewaysOnline} of ${gateways.length} boxes · selected property` : 'No live box data'} icon={Server} loading={Boolean(propertyId) && devicesQuery.isPending} />
        <Metric label="Devices Available" value={propertyId && devicesQuery.isSuccess ? online : '—'} detail={propertyId && devicesQuery.isSuccess ? `${devices.length} visible devices` : 'Information unavailable'} icon={Cpu} />
      </section>
      <div className={styles.middle}>
        <OwnerCard className={styles.performance}><PanelHeader title="Access Activity" href="/access-history" badge="Daily · 7 days" />{hasAttempts ? <DashboardAccessTrend rows={accessActivity} /> : <Unavailable title="Information unavailable" description={propertyId ? 'Daily access activity is temporarily unavailable.' : 'Select a property to view access activity.'} />}</OwnerCard>
        <OwnerCard className={styles.snapshot}><PanelHeader title="Property Snapshot" href="/properties" />{propertiesLoading ? <div className={styles.snapshotGrid}>{[0, 1, 2].map((index) => <div key={index} className={`${styles.skeleton} h-[197px]`} aria-hidden="true" />)}</div> : loadedProperties.length ? <div className={styles.snapshotGrid}>{loadedProperties.slice(0, 3).map((house) => {
          const selected = house.id === propertyId;
          return <Link key={house.id} href={`/properties/${encodeURIComponent(house.id)}`} className={styles.property}><div className={styles.propertyPhoto}><PropertyImage src={house.imageUrl} alt={house.name} /><span>{house.status}</span></div><div className={styles.propertyCopy}><h3>{house.name}</h3><p>{house.address || 'Location not provided'}</p><ul><li><DoorOpen />{selected && roomsQuery.isSuccess ? `${rooms.length} Rooms` : 'Room count unavailable'}</li><li><Cpu />{selected && devicesQuery.isSuccess ? `${devices.length} Devices` : 'Device count unavailable'}</li><li><Users />{selected && hasAccess ? `${access.activeGuests} Guests with access¹` : 'Guest count unavailable'}</li></ul></div></Link>;
        })}</div> : <Unavailable icon={House} title={propertiesError ? 'Properties unavailable' : 'No properties assigned'} description={propertiesError ? 'Please retry loading your authorized portfolio.' : 'Your authorized properties will appear here once assigned to your account.'} />}</OwnerCard>
      </div>
      <div className={styles.lower}>
        <OwnerCard className={styles.lowerCard}><PanelHeader title="Guest Access Overview" href="/access-passes" /><div className={styles.accessMetrics}>{[
          { label: 'Active passes', value: hasAccess ? access.active : '—', note: 'Loaded records¹', icon: LockKeyhole },
          { label: 'Expiring soon', value: hasAccess ? access.expiresSoon : '—', note: 'In next 7 days¹', icon: Clock3 },
          { label: 'Revoked', value: hasAccess ? access.revoked : '—', note: 'Loaded records¹', icon: Ban },
          { label: 'Access attempts', value: hasAttempts ? attemptsTotal : '—', note: 'Last 7 calendar days', icon: Fingerprint },
        ].map((metric) => <div className={styles.accessMetric} key={metric.label}><span><metric.icon size={22} strokeWidth={1.6} /></span><strong>{metric.value}</strong><p>{metric.label}</p><small>{metric.note}</small></div>)}</div></OwnerCard>
        <OwnerCard className={styles.lowerCard}><PanelHeader title="Pass Status" href="/access-passes" />{hasAccess && returnedPasses.length ? <StatusDonut center={returnedPasses.length} label="Returned passes" items={[{ name: 'Active', value: stableActivePasses, color: '#20B15A' }, { name: 'Expiring soon', value: access.expiresSoon, color: '#F59E0B' }, { name: 'Revoked', value: access.revoked, color: '#FF8090' }, { name: 'Other', value: otherPasses, color: '#C7CBD6' }]} /> : <Unavailable icon={LockKeyhole} title={hasAccess ? 'No pass records' : 'Information unavailable'} description={hasAccess ? 'No guest passes have been returned for this property.' : propertyId ? 'Pass information is temporarily unavailable.' : 'Select a property to view pass status.'} />}</OwnerCard>
        <OwnerCard className={styles.lowerCard}><PanelHeader title="Recent Property Activity" href="/access-history" />{hasAttempts && attempts.length ? <div className={styles.history}>{attempts.slice(0, 4).map((attempt) => <Link key={attempt.id} href="/access-history"><span className={styles.historyIcon}><KeyRound size={13} /></span><div className="min-w-0"><strong>{attempt.decision === 'GRANTED' ? 'Access authorized' : 'Access denied'}</strong><p className="truncate">{attempt.guest?.displayName ?? 'Guest not provided'} · {attempt.accessPoint?.displayName ?? 'Access point'}</p></div><time dateTime={attempt.attemptedAt}>{new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit' }).format(new Date(attempt.attemptedAt))}</time></Link>)}</div> : <Unavailable icon={ShieldCheck} title={hasAttempts ? 'No access activity this week' : 'Activity unavailable'} description={hasAttempts ? 'No access attempts were returned for the last seven calendar days.' : propertyId ? 'Access activity could not be loaded for this property.' : 'Select an assigned property to see its access activity.'} />}</OwnerCard>
      </div>
      <p className={styles.context}>¹ Access summaries use up to 100 returned passes and 100 recent attempts across seven calendar days for {propertyContext}; they do not indicate physical occupancy.</p>
    </div>
    <aside className={styles.rail} aria-label="Owner actions and operations">
      <OwnerCard className={styles.quick}><PanelHeader title="Quick Actions" /><div className={styles.quickGrid}>{accessAllowed ? <Link href="/access-passes/new" className={styles.quickAction}><UserRoundPlus />Create Guest Pass</Link> : <button type="button" disabled title="An authorized property is required" className={styles.quickAction}><UserRoundPlus />Create Guest Pass<small>Select a property first</small></button>}<button type="button" disabled title="Property notes are not available" className={styles.quickAction}><FileText />Add Property Note<small>Not available</small></button><button type="button" disabled title="Maintenance scheduling is not available" className={styles.quickAction}><Wrench />Schedule Maintenance<small>Not available</small></button><Link href="/devices" className={styles.quickAction}><Cpu />Open Devices</Link></div></OwnerCard>
      <OwnerCard className={styles.arrivals}><PanelHeader title="Today’s Arrivals & Departures" /><Unavailable icon={CalendarDays} title="Stay information unavailable" description="Guest access validity is not a check-in or check-out. Arrival and departure records are unavailable." /></OwnerCard>
      <OwnerCard className={styles.suggestions}><PanelHeader title="Smart Suggestions" />{(hasAccess && access.expiresSoon > 0) || (propertyId && devicesQuery.isSuccess && offline > 0) ? <div>{hasAccess && access.expiresSoon > 0 && <Link href="/access-passes" className={styles.suggestion}><span className={styles.suggestionIcon}><Clock3 size={22} /></span><div><strong>Review expiring access</strong><p>{access.expiresSoon} loaded active passes expire in the next 7 days.</p></div><ChevronRight size={15} className="ml-auto shrink-0" /></Link>}{propertyId && devicesQuery.isSuccess && offline > 0 && <Link href="/devices" className={styles.suggestion}><span className={styles.suggestionIcon}><Cpu size={22} /></span><div><strong>Review device availability</strong><p>{offline} visible devices report offline or error status.</p></div><ChevronRight size={15} className="ml-auto shrink-0" /></Link>}<p className={styles.context}>Based only on returned property records.</p></div> : <Unavailable icon={Sparkles} title={propertyId ? 'No supported suggestions' : 'No property insights yet'} description={propertyId ? 'Suggestions appear when returned access or device records need attention.' : 'Property insights become available when an authorized property is assigned.'} />}</OwnerCard>
    </aside>
  </div>;
}
