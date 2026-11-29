'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowDownUp, Box, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Cpu, DoorOpen, Grid2X2, House, List, LockKeyhole, MapPin, Plug, Search, Shield, Star, Users, Wrench, X, Zap, type LucideIcon } from 'lucide-react';
import { useOwnerProperty } from '@/hooks/useOwnerProperty';
import { useRoomsByProperty } from '@/hooks/useRooms';
import { useDevicesByProperty } from '@/hooks/useDevices';
import { OwnerCard, PropertyImage } from '@/components/owner/OwnerUI';
import { OwnerButton } from '@/components/owner/OwnerPrimitives';
import { filterProperties, propertyConnectivity, type PropertyFilters } from '@/components/properties/propertyDirectory';
import styles from '@/components/properties/Properties.module.css';
import { cn } from '@/lib/utils';
import type { House as Property } from '@/types/domain';

const PAGE_SIZE = 6;

export default function PropertiesPage() {
  const query = useOwnerProperty();
  const [filters, setFilters] = useState<PropertyFilters>({ search: '', status: 'all', location: 'all', sort: 'name' });
  const [page, setPage] = useState(0);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [showRail, setShowRail] = useState(true);
  const properties = query.error ? [] : query.houses;
  const filtered = useMemo(() => filterProperties(properties, filters), [properties, filters]);
  const locations = [...new Set(properties.map((property) => property.address).filter(Boolean))].sort();
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const updateFilters = (next: Partial<PropertyFilters>) => { setFilters((current) => ({ ...current, ...next })); setPage(0); };
  const selected = query.error ? undefined : query.selectedProperty;

  return <div className={styles.directory}>
    <OwnerCard className={styles.main}>
      <header className={styles.heading}><div><h1>My Properties</h1><p>Browse and manage all your properties from one place.</p></div>{!showRail && <OwnerButton variant="ghost" onClick={() => setShowRail(true)}>Show selected property</OwnerButton>}</header>
      <div className={styles.toolbar}>
        <label className={styles.search}><Search aria-hidden="true" /><input aria-label="Search properties" placeholder="Search properties..." value={filters.search} onChange={(event) => updateFilters({ search: event.target.value })} /></label>
        <Filter label="Filter location" icon={MapPin} value={filters.location} onChange={(value) => updateFilters({ location: value })}><option value="all">All Locations</option>{locations.map((location) => <option value={location} key={location}>{location}</option>)}</Filter>
        <Filter label="Filter status" icon={CircleCheck} value={filters.status} onChange={(value) => updateFilters({ status: value })}><option value="all">All Status</option><option value="active">Active</option><option value="maintenance">Maintenance</option><option value="inactive">Inactive</option></Filter>
        <Filter label="Sort properties" icon={ArrowDownUp} value={filters.sort} onChange={(value) => updateFilters({ sort: value as PropertyFilters['sort'] })} className={styles.sort}><option value="name">Sort by: Name A–Z</option><option value="name-desc">Sort by: Name Z–A</option><option value="status">Sort by: Status</option></Filter>
        <div className={styles.views} role="group" aria-label="Property display"><button type="button" aria-label="Grid view" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 size={17} /></button><button type="button" aria-label="List view" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={17} /></button></div>
      </div>
      <div className={cn(styles.grid, view === 'list' && styles.list)} aria-label="Property results" aria-busy={query.isLoading}>
        {query.isLoading ? [0, 1, 2, 3, 4, 5].map((index) => <div key={index} className={cn(styles.card, styles.skeleton)} aria-hidden="true" />) : query.error ? <div className={styles.empty} role="alert"><House /><h2>Properties unavailable</h2><p>Your authorized portfolio could not be loaded. Please try again.</p><OwnerButton className="mt-4" onClick={() => { void query.refetch(); }}>Try again</OwnerButton></div> : visible.length ? visible.map((property) => <PropertyCard key={property.id} property={property} selected={selected?.id === property.id} onSelect={() => { query.setSelectedPropertyId(property.id); setShowRail(true); }} />) : <div className={styles.empty}><House /><h2>{properties.length ? 'No properties match these filters' : 'No properties assigned'}</h2><p>{properties.length ? 'Try another name, location, or status to find an authorized property.' : 'Your properties will appear here when access is assigned to your account.'}</p>{properties.length > 0 && <OwnerButton variant="secondary" className="mt-4" onClick={() => updateFilters({ search: '', status: 'all', location: 'all' })}>Clear filters</OwnerButton>}</div>}
      </div>
      <footer className={styles.pagination}><span>{filtered.length ? `Showing ${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, filtered.length)} of ${filtered.length} properties` : 'Showing 0 properties'}</span><nav className={styles.pages} aria-label="Property pages"><button type="button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={14} /></button>{Array.from({ length: pages }, (_, index) => index).filter((index) => index === 0 || index === pages - 1 || Math.abs(index - currentPage) <= 1).map((index) => <button type="button" key={index} aria-label={`Page ${index + 1}`} aria-current={currentPage === index ? 'page' : undefined} onClick={() => setPage(index)}>{index + 1}</button>)}<button type="button" aria-label="Next page" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight size={14} /></button></nav></footer>
    </OwnerCard>
    {showRail ? <SelectedProperty property={selected} loading={query.isLoading} onClose={() => setShowRail(false)} /> : <aside><OwnerButton variant="secondary" onClick={() => setShowRail(true)}>Show selected property</OwnerButton></aside>}
  </div>;
}

function Filter({ label, icon: Icon, value, onChange, children, className }: { label: string; icon: LucideIcon; value: string; onChange: (value: string) => void; children: React.ReactNode; className?: string }) {
  return <label className={cn(styles.filter, className)}><Icon aria-hidden="true" /><select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select><ChevronDown className={styles.chevron} aria-hidden="true" /></label>;
}

function PropertyCard({ property, selected, onSelect }: { property: Property; selected: boolean; onSelect: () => void }) {
  // Only the six visible cards mount these cached, property-scoped queries.
  const rooms = useRoomsByProperty(property.id);
  const devices = useDevicesByProperty(property.id);
  const connectivity = propertyConnectivity(devices.data, !devices.isSuccess);
  return <article className={cn(styles.card, selected && styles.cardSelected)}><button type="button" className={styles.selectCard} onClick={onSelect} aria-pressed={selected} aria-label={`Select ${property.name}`}><div className={styles.photo}><PropertyImage src={property.imageUrl} alt={property.name} />{selected && <span className={styles.selectedBadge}>Selected</span>}</div><div className={styles.copy}><div className={styles.titleRow}><h2>{property.name}</h2><span className={styles.status} data-tone={connectivity.tone} title="Connectivity derived from returned devices">{connectivity.label}</span></div><p className={styles.address}><MapPin /><span>{property.address || 'Location unavailable'}</span></p></div><div className={styles.stats}><div className={styles.stat}><strong>{rooms.isSuccess ? rooms.data.length : '—'}</strong><p>Rooms</p></div><div className={styles.stat}><strong>{devices.isSuccess ? devices.data.length : '—'}</strong><p>Devices</p></div><div className={styles.stat}><strong>— <small>kWh</small></strong><p>Not available</p></div></div><div className={styles.cardFooter}><span className={styles.footerIcon}><Shield size={18} /></span><div><strong>Security unavailable</strong><p>Property status: {property.status}</p></div><LockKeyhole aria-hidden="true" /></div></button><button type="button" className={styles.favorite} disabled aria-label={`Favorite ${property.name} unavailable`} title="Favorite persistence is not supported by the current Owner API"><Star size={16} /></button></article>;
}

function SelectedProperty({ property, loading, onClose }: { property?: Property; loading: boolean; onClose: () => void }) {
  const rooms = useRoomsByProperty(property?.id ?? '');
  const devices = useDevicesByProperty(property?.id ?? '');
  const connectivity = propertyConnectivity(devices.data, !devices.isSuccess);
  const detailsHref = property ? `/properties/${encodeURIComponent(property.id)}` : undefined;
  return <aside><OwnerCard className={styles.rail}><div className={styles.railHeader}><h2>Selected Property</h2><button type="button" onClick={onClose} aria-label="Close selected property"><X size={16} /></button></div>{property ? <div className={styles.identity}><div className={styles.identityPhoto}><PropertyImage src={property.imageUrl} alt={property.name} /></div><div className="min-w-0"><h3 className="truncate">{property.name}</h3><p>{property.address || 'Location unavailable'}</p><span className={styles.status} data-tone={connectivity.tone}>{connectivity.label}</span></div></div> : <div className={styles.railEmpty}><House /><p>{loading ? 'Loading your properties…' : 'Select a property to see its details.'}</p></div>}<button type="button" disabled className={styles.live3d} title="Live 3D is not supported by the current Owner platform"><Box size={17} />View Live 3D · unavailable</button>
    <section className={styles.section}><h3>Quick Stats</h3><div className={styles.quickStats}><QuickStat icon={DoorOpen} label="Rooms" value={property && rooms.isSuccess ? rooms.data.length : '—'} /><QuickStat icon={Cpu} label="Devices Online" value={property && devices.isSuccess ? <>{connectivity.online ?? 0} <small>/ {devices.data.length}</small></> : '—'} /><QuickStat icon={Zap} label="Energy Today" value={<>— <small>kWh</small></>} /><QuickStat icon={Shield} label="Security Status" value={<small>Not available</small>} /></div>{property && (rooms.isError || devices.isError) && <p className={styles.caption}>Some property stats could not be loaded. <button type="button" className="underline" onClick={() => { void rooms.refetch(); void devices.refetch(); }}>Retry</button></p>}</section>
    <section className={styles.section}><h3>Favorite Actions</h3><div className={styles.railActions}><RailAction icon={DoorOpen} label="Live 3D OfficeSpace View" unavailable="3D view is not supported" /><RailAction icon={Cpu} label="Devices Management" href={property ? '/devices' : undefined} unavailable={!property ? 'Select a property first' : undefined} /><RailAction icon={Zap} label="Energy Dashboard" unavailable="Energy data is not supported" /><RailAction icon={Shield} label="Security Center" unavailable="Security state is not supported" /><RailAction icon={Wrench} label="Maintenance Requests" unavailable="Maintenance API is not available" /></div></section>
    <section className={styles.section}><h3>Property Settings</h3><div className={styles.railActions}><RailAction icon={House} label="Property Details" href={detailsHref} unavailable={!property ? 'Select a property first' : undefined} /><RailAction icon={Plug} label="Integrations" unavailable="Property integrations are not supported" /><RailAction icon={Users} label="Users & Access" href={property ? '/guests' : undefined} unavailable={!property ? 'Select a property first' : undefined} /></div></section><p className={styles.caption}>Online status reflects returned device connectivity, not the property’s active/inactive administrative status.</p>
    </OwnerCard></aside>;
}

function QuickStat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: React.ReactNode }) { return <div className={styles.quickStat}><div><Icon /><span>{value}</span></div><p>{label}</p></div>; }
function RailAction({ icon: Icon, label, href, unavailable }: { icon: LucideIcon; label: string; href?: string; unavailable?: string }) {
  const content = <><Icon /><span>{label}{unavailable && <small>Unavailable</small>}</span><ChevronRight /></>;
  return href ? <Link href={href} className={styles.railAction}>{content}</Link> : <button type="button" disabled className={styles.railAction} title={unavailable}>{content}</button>;
}
