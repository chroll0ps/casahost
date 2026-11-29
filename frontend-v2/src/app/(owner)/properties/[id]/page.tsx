'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChartColumn, ChevronLeft, ChevronRight, Cpu, DoorOpen, Grid2X2, House, Image as ImageIcon, KeyRound, List, MapPin, ShieldCheck, Star, Users, X, type LucideIcon } from 'lucide-react';
import { useHouse } from '@/hooks/useHouses';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useRoomsByProperty } from '@/hooks/useRooms';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { useAuthStore } from '@/lib/stores/useAuthStore';
import { guestAccessApi } from '@/lib/guest-access/api';
import { OwnerCard, PropertyImage, RoomImage } from '@/components/owner/OwnerUI';
import { propertyConnectivity } from '@/components/properties/propertyDirectory';
import { QuickControlCard, hasRenderableDeviceControls } from '@/components/devices/FlagshipDeviceControls';
import styles from '@/components/properties/PropertyDetails.module.css';
import { cn } from '@/lib/utils';

function PanelHead({ title, subtitle, href, children }: { title: string; subtitle?: string; href?: string; children?: React.ReactNode }) {
  return <div className={styles.panelHead}><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{href && <Link href={href}>View all</Link>}{children}</div>;
}
function Empty({ title, description, icon: Icon = House }: { title: string; description: string; icon?: LucideIcon }) {
  return <div className={styles.empty}><Icon aria-hidden="true" /><strong>{title}</strong><p>{description}</p></div>;
}
function HeroMetric({ label, value, detail, icon: Icon }: { label: string; value: React.ReactNode; detail: string; icon: LucideIcon }) {
  return <div className={styles.metric}><div className={styles.metricHead}><span><Icon /></span>{label}</div><strong>{value}</strong><p>{detail}</p></div>;
}

export default function PropertyDetailsPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id ?? '');
  const propertyQuery = useHouse(id);
  const propertyContext = useOwnerProperty();
  // Dependent requests are gated by the authorized property response.
  const property = propertyQuery.isError ? undefined : propertyQuery.data;
  const scope = property?.id ?? '';
  React.useEffect(() => {
    if (scope && propertyContext.selectedPropertyId !== scope && propertyContext.houses.some((house) => house.id === scope)) propertyContext.setSelectedPropertyId(scope);
  }, [scope, propertyContext]);
  const roomsQuery = useRoomsByProperty(scope);
  const devicesQuery = useDevicesByProperty(scope);
  const context = useAuthStore((state) => state.context);
  const accessAllowed = Boolean(scope) && !context.permissions.some((claim) => claim.capability === 'canManageGuestAccess' && claim.effect === 'DENY' && (!claim.resourceId || claim.resourceId === scope));
  const attemptsQuery = useQuery({ queryKey: ['owner-property', 'attempts', scope], queryFn: () => guestAccessApi.attempts(scope, { page: 0, limit: 4 }), enabled: accessAllowed });
  const [filter, setFilter] = useState<'all' | 'indoor' | 'outdoor'>('all');
  const [listView, setListView] = useState(false);
  const rooms = (roomsQuery.isError ? [] : roomsQuery.data ?? []).filter((room) => room.houseId === scope);
  const devices = (devicesQuery.isError ? [] : devicesQuery.data ?? []).filter((device) => (!device.propertyId || device.propertyId === scope) && device.permissions?.canView !== false);
  const connectivity = propertyConnectivity(devices, !devicesQuery.isSuccess);
  const indoor = rooms.filter((room) => room.type !== 'exterior');
  const outdoor = rooms.filter((room) => room.type === 'exterior');
  const visibleRooms = filter === 'indoor' ? indoor : filter === 'outdoor' ? outdoor : rooms;
  const controllable = devices.filter(hasRenderableDeviceControls);
  const attempts = accessAllowed && attemptsQuery.isSuccess ? attemptsQuery.data.content : [];
  const canShowProperty = Boolean(property);

  return <div className={styles.page}>
    {propertyQuery.isError && <div role="alert" className={styles.notice}>This property is unavailable or you do not have access. <Link href="/properties" className="underline">Back to properties</Link> · <button type="button" className="underline" onClick={() => { void propertyQuery.refetch(); }}>Try again</button></div>}
    <OwnerCard className={styles.hero}><div className={styles.heroPhoto}><PropertyImage src={property?.imageUrl} alt={property?.name ?? 'Property'} /><button type="button" disabled className={cn(styles.photoArrow, styles.previous)} aria-label="Previous photo unavailable" title="Only one property photo is available"><ChevronLeft size={16} /></button><button type="button" disabled className={cn(styles.photoArrow, styles.next)} aria-label="Next photo unavailable" title="Only one property photo is available"><ChevronRight size={16} /></button>{property?.imageUrl ? <Dialog.Root><Dialog.Trigger asChild><button type="button" className={styles.photos}><ImageIcon size={13} />View photo</button></Dialog.Trigger><Dialog.Portal><Dialog.Overlay className={styles.photoOverlay} /><Dialog.Content className={styles.photoDialog}><Dialog.Title className="sr-only">{property.name} photo</Dialog.Title><Dialog.Description className="sr-only">Property photo</Dialog.Description><img src={property.imageUrl} alt={property.name} /><Dialog.Close className={styles.photoClose} aria-label="Close photo"><X size={20} /></Dialog.Close></Dialog.Content></Dialog.Portal></Dialog.Root> : <button type="button" disabled className={styles.photos}><ImageIcon size={13} />Use property image</button>}{property?.imageUrl && <span className={styles.photoDots} aria-hidden="true" />}</div>
    <div className={styles.heroBody}><div className={styles.identity}><span className={styles.status} data-tone={connectivity.tone}>{connectivity.label}</span><h1>{property?.name ?? (propertyQuery.isLoading ? 'Loading property…' : 'Property unavailable')}</h1><p className={styles.location}><MapPin />{property?.address || 'Location not available'}</p><div className={styles.conditions}><div><p>Local time</p><strong>Not provided</strong></div><div><p>Weather</p><strong>Not available</strong></div></div><a href="#property-operations" className={cn('owner-button owner-button-primary', styles.live)}>Open live overview<ChevronRight size={16} /></a></div><div className={styles.heroMetrics}><HeroMetric icon={Cpu} label="Devices Online" value={canShowProperty && devicesQuery.isSuccess ? <>{connectivity.online ?? 0} <small>/ {devices.length}</small></> : '—'} detail={canShowProperty && devicesQuery.isSuccess && devices.length ? `${Math.round((connectivity.online ?? 0) / devices.length * 100)}% of visible devices online` : 'Information unavailable'} /><HeroMetric icon={Users} label="Guest Stay Status" value="—" detail="Stay information is unavailable" /><HeroMetric icon={ChartColumn} label="Occupancy (This Month)" value="—" detail="Occupancy data is not available" /></div></div></OwnerCard>
    <div className={styles.content}><div className={styles.main}>
      <OwnerCard id="property-operations" className={styles.operations}><PanelHead title="Property Operations Overview" subtitle="Live status by room · Control, monitor and manage your villa"><div className={styles.filters}><button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All Rooms ({roomsQuery.isSuccess ? rooms.length : '—'})</button><button type="button" aria-pressed={filter === 'indoor'} onClick={() => setFilter('indoor')}>Indoor ({roomsQuery.isSuccess ? indoor.length : '—'})</button><button type="button" aria-pressed={filter === 'outdoor'} onClick={() => setFilter('outdoor')}>Outdoor ({roomsQuery.isSuccess ? outdoor.length : '—'})</button><button type="button" aria-label="Room grid view" aria-pressed={!listView} onClick={() => setListView(false)}><Grid2X2 size={13} /></button><button type="button" aria-label="Room list view" aria-pressed={listView} onClick={() => setListView(true)}><List size={13} /></button></div></PanelHead>
      {propertyQuery.isLoading || (scope && roomsQuery.isPending) ? <div className={styles.roomGrid} aria-label="Loading rooms">{[0, 1, 2, 3, 4, 5, 6, 7].map((index) => <div key={index} className={cn(styles.room, styles.skeleton)} aria-hidden="true" />)}</div> : visibleRooms.length ? <div className={cn(styles.roomGrid, listView && styles.roomList)}>{visibleRooms.map((room) => {
        const roomDevices = devices.filter((device) => device.roomId === room.id);
        const status = propertyConnectivity(roomDevices, !devicesQuery.isSuccess);
        return <Link href={`/rooms/${encodeURIComponent(room.id)}`} className={styles.room} key={room.id}><div className={styles.roomPhoto}><RoomImage src={room.imageUrl} alt="" roomType={room.type} /></div><div className={styles.roomInfo}><h3><span>{room.name}</span><ChevronRight /></h3><p>{status.label} devices</p><p><Cpu />{devicesQuery.isSuccess ? `${status.online ?? 0}/${roomDevices.length} online` : 'State unavailable'}</p><small>{room.type.replaceAll('_', ' ')}</small></div></Link>;
      })}</div> : <Empty icon={DoorOpen} title={roomsQuery.isError ? 'Rooms unavailable' : canShowProperty ? 'No rooms in this view' : 'Property not available'} description={roomsQuery.isError ? 'Room records could not be loaded. No device or occupancy state has been inferred.' : canShowProperty ? 'Only rooms returned for this authorized property are shown.' : 'An authorized property is required to load its rooms.'} />}</OwnerCard>
      <OwnerCard className={styles.controls}><PanelHead title="Quick Controls" subtitle="Available devices at this property" />{controllable.length ? <div className={styles.controlGrid}>{controllable.map((device) => <QuickControlCard key={device.id} device={device} detailsHref={`/devices/${encodeURIComponent(device.id)}`} compact />)}</div> : <Empty icon={Cpu} title="Controls unavailable" description="No controllable devices are available at this property." />}</OwnerCard>
      <div className={styles.lower}><OwnerCard className={styles.lowerCard}><PanelHead title="Favorite Rooms" /><Empty icon={Star} title="Favorites are not available" description="Saved room favorites are not available." /></OwnerCard><OwnerCard className={styles.lowerCard}><PanelHead title="Recent Activity" href={property ? `/access-history?propertyId=${encodeURIComponent(property.id)}` : undefined} />{attempts.length ? <div className={styles.activity}>{attempts.map((attempt) => <Link href={`/access-history?propertyId=${encodeURIComponent(scope)}`} key={attempt.id}><span className={styles.activityIcon}><KeyRound size={13} /></span><div><strong>{attempt.decision === 'GRANTED' ? 'Access authorized' : 'Access denied'}</strong><p>{attempt.guest?.displayName ?? 'Guest not provided'} · {attempt.accessPoint?.displayName ?? 'Access point'}</p></div></Link>)}</div> : <Empty icon={ShieldCheck} title={attemptsQuery.isSuccess ? 'No recent access activity' : 'Activity unavailable'} description="Only authorized access decisions are shown; they do not confirm a physical door action." />}</OwnerCard><OwnerCard className={styles.lowerCard}><PanelHead title="Upcoming Guest Stay" /><Empty icon={CalendarDays} title="Stay data unavailable" description="Access-pass dates are not guest stays or reservations." /></OwnerCard></div>
    </div><aside className={styles.rail}>
      <OwnerCard className={styles.railCard}><PanelHead title="Guest Experience" /><Empty icon={Users} title="Guest stay details unavailable" description="Check-in, check-out, physical occupancy and concierge requests are unavailable." /></OwnerCard>
      <OwnerCard className={styles.railCard}><PanelHead title="Guest Satisfaction" /><div className={styles.rating}><div className={styles.ratingRing} aria-label="Guest rating unavailable"><strong>—</strong><span>No review data</span></div><div className={styles.ratingCopy}><strong>Reviews not available</strong><p>No guest review dataset is connected. Ratings and review counts are not estimated.</p></div></div></OwnerCard>
      <OwnerCard className={cn(styles.railCard, styles.highlight)}><PanelHead title="Property Highlights" /><div className={styles.highlightBody}><div className={styles.highlightPhoto}><PropertyImage src={property?.imageUrl} alt="" /></div><div className="min-w-0"><h3>{property?.name ?? 'No property available'}</h3><p>{property?.address || 'Location information not available.'}</p></div></div><div className={styles.highlightFacts}><div className={styles.highlightFact}><MapPin /><div><strong>Location</strong><p>{property?.address ? 'Provided location' : 'Not provided'}</p></div></div><div className={styles.highlightFact}><House /><div><strong>Property status</strong><p>{property?.status ?? 'Unavailable'}</p></div></div><div className={styles.highlightFact}><Star /><div><strong>Guest reviews</strong><p>Not available</p></div></div></div></OwnerCard>
    </aside></div>
  </div>;
}
