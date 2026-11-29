import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import type { EChartsCoreOption } from 'echarts';
import {
  Activity, ArrowLeft, Bell, Building2, Check, ChevronDown, ChevronLeft, Clipboard,
  Copy, FileBarChart, HardDrive, House, Mail, MapPin, Menu, MessageSquare, MoreHorizontal,
  PanelRightOpen, Pencil, RefreshCw, RotateCw, Search, ShieldCheck, Siren,
  SlidersHorizontal, Stethoscope, Users, Wifi, Wrench, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';

import villaStrip from '../assets/images/dashboard-villas-strip.png';
import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { CasahostWordmark } from '../components/casahost-wordmark';
import { EChartsPanel } from '../components/charts/echarts-panel';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { usePropertyDetailsQuery } from '../hooks/use-platform-queries';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import type { InstalledEquipment, PropertyActivity, PropertyDetailsSnapshot, PropertyKpi } from '../repositories/interfaces';
import './dashboard-page.css';
import './housings-portfolio-page.css';
import './property-details-page.css';

const navigation: readonly { readonly label: string; readonly icon: LucideIcon; readonly to: string }[] = [
  { label: 'Overview', icon: House, to: '/admin/dashboard' },
  { label: 'Villas', icon: Building2, to: '/admin/housings' },
  { label: 'Clients', icon: Users, to: '/admin/users' },
  { label: 'Devices', icon: HardDrive, to: '/admin/devices' },
];

const tabs = ['Overview', 'Telemetry', 'Rooms', 'Owner Access', 'Gateway', 'Activity'] as const;
type PropertyTab = (typeof tabs)[number];

function VillaCrop({ position, className = '' }: { readonly position: number; readonly className?: string }) {
  return <span aria-hidden="true" className={`property-villa-crop ${className}`} style={{ backgroundImage: `url(${villaStrip})`, backgroundPosition: `${position * 25}% center` }} />;
}

function AdminCrop() {
  return <span aria-hidden="true" className="portfolio-admin-crop" style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: '100% center' }} />;
}

function PropertySkeleton() {
  return <div className="dashboard-state" aria-label="Loading property details"><RefreshCw className="dashboard-state__spinner" size={24} /><h1>Preparing property details</h1><p>Loading identity, operations and installed equipment…</p><div className="dashboard-skeleton-grid" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <span key={index} />)}</div></div>;
}

function PropertyError({ message, retry, notFound }: { readonly message: string; readonly retry: () => void; readonly notFound: boolean }) {
  const navigate = useNavigate();
  return <div className="dashboard-state dashboard-state--error" role="alert"><Siren size={28} /><h1>{notFound ? 'Property not found' : 'Property details are unavailable'}</h1><p>{message}</p><div className="property-state-actions"><button type="button" onClick={() => void navigate('/admin/housings')}><ArrowLeft size={15} /> Back to Villas</button>{!notFound && <button type="button" onClick={retry}><RefreshCw size={15} /> Retry property</button>}</div></div>;
}

function Sparkline({ kpi }: { readonly kpi: PropertyKpi }) {
  const min = Math.min(...kpi.points);
  const max = Math.max(...kpi.points);
  const points = kpi.points.map((point, index) => `${index * 11},${27 - ((point - min) / Math.max(1, max - min)) * 22}`).join(' ');
  return <svg className="property-sparkline" viewBox="0 0 78 30" role="img" aria-label={`${kpi.label} trend values ${kpi.points.join(', ')}`}><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function KpiCard({ kpi }: { readonly kpi: PropertyKpi }) {
  const Icon = kpi.id === 'ONLINE_DEVICES' ? Wifi : kpi.id === 'ACTIVE_ALERTS' ? Siren : kpi.id === 'ENERGY_TODAY' ? Zap : SlidersHorizontal;
  return <article className={`property-kpi property-kpi--${kpi.health.toLowerCase()}`}><div><span>{kpi.label}</span><Icon size={13} strokeWidth={1.5} /></div><strong>{kpi.value}{kpi.id === 'ENERGY_TODAY' && <small> kWh</small>}</strong><p>{kpi.detail}</p><Sparkline kpi={kpi} /></article>;
}

function EnergyChart({ snapshot }: { readonly snapshot: PropertyDetailsSnapshot }) {
  const usage = snapshot.energyUsage;
  const option: EChartsCoreOption = {
    animationDuration: 420,
    color: ['#ff6a00', '#d9dde2'],
    grid: { top: 12, right: 12, bottom: 24, left: 31 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (value: unknown) => `${String(value)} kWh` },
    xAxis: { type: 'category', data: usage.categories, axisTick: { show: false }, axisLine: { lineStyle: { color: '#eceef0' } }, axisLabel: { fontSize: 8, color: '#6f7580' } },
    yAxis: { type: 'value', splitNumber: 3, axisLabel: { fontSize: 8, color: '#7f858e' }, splitLine: { lineStyle: { color: '#f0f1f3' } } },
    series: [{ name: 'This Week', type: 'bar', data: usage.current, barWidth: 9, itemStyle: { borderRadius: [4, 4, 0, 0] } }, { name: 'Last Week', type: 'bar', data: usage.previous, barWidth: 9, itemStyle: { borderRadius: [4, 4, 0, 0] } }],
  };
  const summary = usage.categories.map((day, index) => `${day}: this week ${usage.current[index]} kWh, last week ${usage.previous[index]} kWh`).join('; ');
  return <EChartsPanel className="property-energy-chart" option={option} ariaLabel={`${snapshot.property.name} energy usage. ${summary}`} />;
}

const activityFeatures = tableFeatures({});
const activityColumns = createColumnHelper<typeof activityFeatures, PropertyActivity>();

function ActivityTable({ rows }: { readonly rows: readonly PropertyActivity[] }) {
  const columns = useMemo(() => activityColumns.columns([
    activityColumns.accessor('time', { header: 'Time' }),
    activityColumns.accessor('event', { header: 'Event' }),
    activityColumns.accessor('source', { header: 'Source' }),
    activityColumns.accessor('actor', { header: 'User / System' }),
  ]), []);
  const table = useTable({ features: activityFeatures, data: rows, columns });
  return <div className="property-table-scroll" role="region" aria-label="Recent property activity" tabIndex={0}><table className="property-activity-table"><thead>{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id}><table.FlexRender header={header} /></th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getAllCells().map((cell) => <td key={cell.id}><table.FlexRender cell={cell} /></td>)}</tr>)}</tbody></table></div>;
}

const equipmentFeatures = tableFeatures({});
const equipmentColumns = createColumnHelper<typeof equipmentFeatures, InstalledEquipment>();

function EquipmentTable({ rows, onDiagnostics }: { readonly rows: readonly InstalledEquipment[]; readonly onDiagnostics: (instanceId: string) => void }) {
  const columns = useMemo(() => equipmentColumns.columns([
    equipmentColumns.accessor('displayName', { header: 'Installed Instance', cell: ({ row }) => <span className="equipment-name"><HardDrive size={15} /><span><strong>{row.original.displayName}</strong><small>{row.original.modelName} · {row.original.modelCode}</small></span></span> }),
    equipmentColumns.accessor('roomName', { header: 'Room' }),
    equipmentColumns.accessor('runtimeStatus', { header: 'Runtime', cell: ({ getValue }) => <span className={`equipment-status equipment-status--${getValue().toLowerCase()}`}><i />{getValue()}</span> }),
    equipmentColumns.accessor('installedDate', { header: 'Installed' }),
    equipmentColumns.accessor('ownerAccess', { header: 'Owner Access', cell: ({ getValue }) => <span className={`owner-access owner-access--${getValue().toLowerCase()}`}>{getValue().replace('_', ' ')}</span> }),
    equipmentColumns.display({ id: 'commands', header: 'Allowed Commands', cell: ({ row }) => row.original.allowedCommands.length ? <span className="command-list">{row.original.allowedCommands.map((command) => <code key={command.code} title={command.code}>{command.label}</code>)}</span> : <span className="no-commands">None</span> }),
    equipmentColumns.display({ id: 'traceability', header: 'Traceability', cell: ({ row }) => <details className="equipment-details"><summary>Details</summary><div><p><b>Catalog model</b><span>{row.original.modelName} ({row.original.modelCode})</span><small>{row.original.catalogItemId} · {row.original.modelId}</small></p><p><b>Inventory allocation</b><span>Serial {row.original.inventorySerial}</span><small>{row.original.inventoryItemId} · {row.original.inventoryCondition}</small></p><p><b>Installed instance</b><span>{row.original.displayName}</span><small>{row.original.instanceId} · {row.original.roomName}</small></p><p><b>Owner permission</b><span>{row.original.ownerAccess.replace('_', ' ')}</span><small>{row.original.allowedCommands.length ? row.original.allowedCommands.map((command) => command.code).join(', ') : 'No commands allowed'}</small></p><button type="button" onClick={() => onDiagnostics(row.original.instanceId)}><Stethoscope size={12} /> Run diagnostics</button></div></details> }),
  ]), [onDiagnostics]);
  const table = useTable({ features: equipmentFeatures, data: rows, columns });
  if (rows.length === 0) return <div className="property-empty-equipment"><HardDrive size={22} /><strong>No equipment installed</strong><span>Installed property instances will appear after deployment.</span></div>;
  return <div className="equipment-table-scroll" role="region" aria-label="Installed equipment table" tabIndex={0}><table className="equipment-table" aria-label="Installed equipment table"><thead>{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id}><table.FlexRender header={header} /></th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getAllCells().map((cell) => <td key={cell.id}><table.FlexRender cell={cell} /></td>)}</tr>)}</tbody></table></div>;
}

function OverviewTab({ snapshot, announce }: { readonly snapshot: PropertyDetailsSnapshot; readonly announce: (message: string) => void }) {
  return <div className="property-overview-grid"><article className="property-panel energy-panel"><header><div><h2>Energy Usage</h2><strong>{snapshot.energyUsage.totalKwh} <small>kWh</small></strong><p>{snapshot.energyUsage.comparisonPercent}% vs last week <span>↘</span></p></div><span className="energy-legend"><i />This Week <i />Last Week</span></header><EnergyChart snapshot={snapshot} /></article><article className="property-panel activity-panel"><header><h2>Recent Activity</h2><button type="button" onClick={() => announce('The full Phase 8 activity history is shown in the Activity tab.')}>View all</button></header><ActivityTable rows={snapshot.activities} /><button type="button" onClick={() => announce('The full Phase 8 activity history is shown in the Activity tab.')}>View full activity log ↗</button></article></div>;
}

function TabContent({ tab, snapshot, announce, diagnostics }: { readonly tab: PropertyTab; readonly snapshot: PropertyDetailsSnapshot; readonly announce: (message: string) => void; readonly diagnostics: (instanceId?: string) => void }) {
  const navigate = useNavigate();
  if (tab === 'Overview') return <OverviewTab snapshot={snapshot} announce={announce} />;
  if (tab === 'Telemetry') return <section className="property-secondary-panel" aria-labelledby="telemetry-heading"><div className="secondary-heading"><div><h2 id="telemetry-heading">Live Telemetry</h2><p>Operational readings returned by the property repository.</p></div><span><Activity size={13} /> Updated 2 min ago</span></div><div className="telemetry-detail-grid">{snapshot.telemetry.map((item) => <article key={item.label}><span>{item.label}</span><strong>{item.value} <small>{item.unit}</small></strong><p><i />{item.state}</p></article>)}</div></section>;
  if (tab === 'Rooms') return <section className="property-secondary-panel equipment-section" aria-labelledby="equipment-heading"><div className="secondary-heading"><div><h2 id="equipment-heading">Rooms & Installed Equipment</h2><p>Room cards summarize connected endpoints; the table provides complete traceability for the equipment records included here.</p></div><span>{snapshot.installedEquipment.length} traceability records shown</span></div><div className="room-strip">{snapshot.rooms.map((room) => <article key={room.id}><span><Building2 size={14} /></span><div><strong>{room.name}</strong><small>{room.floor} · {room.deviceCount} connected endpoints</small></div><i className={`room-health room-health--${room.health.toLowerCase()}`} /></article>)}</div><EquipmentTable rows={snapshot.installedEquipment} onDiagnostics={diagnostics} /><p className="equipment-scope-note">Room totals cover all connected endpoints reported for each room. This table lists the {snapshot.installedEquipment.length} installed instances with catalog, inventory and owner-permission traceability supplied by the current repository snapshot.</p><p className="security-note"><ShieldCheck size={13} /> Commands shown are owner-permission codes only. Sensitive infrastructure configuration remains behind the backend boundary.</p></section>;
  if (tab === 'Owner Access') return <section className="property-secondary-panel gateway-panel" aria-labelledby="owner-access-heading"><div className="secondary-heading"><div><h2 id="owner-access-heading">Owner Device Access</h2><p>Persisted authorization policy for installed devices and explicit supported commands.</p></div><span className="healthy-pill"><i />Backend enforced</span></div><div className="gateway-visual"><span><ShieldCheck size={28} /></span><div><strong>{snapshot.owner.name}</strong><small>{snapshot.property.name} owner membership</small></div><dl><div><dt>Installed instances</dt><dd>{snapshot.installedEquipment.length}</dd></div><div><dt>Policy scope</dt><dd>Property → command</dd></div><div><dt>Current access</dt><dd>Explicit + inherited</dd></div><div><dt>Final authority</dt><dd>Spring Boot</dd></div></dl><button type="button" onClick={() => void navigate(`/admin/users/${snapshot.owner.userId}/device-permissions?houseId=${snapshot.property.id}`)}><ShieldCheck size={14} /> Manage owner permissions</button></div></section>;
  if (tab === 'Gateway') return <section className="property-secondary-panel gateway-panel" aria-labelledby="gateway-heading"><div className="secondary-heading"><div><h2 id="gateway-heading">Gateway</h2><p>Safe backend-reported gateway health. No direct device connection is made.</p></div><span className="healthy-pill"><i />Online</span></div><div className="gateway-visual"><span><Wifi size={28} /></span><div><strong>{snapshot.gateway.displayName}</strong><small>{snapshot.gateway.firmware}</small></div><dl><div><dt>Last heartbeat</dt><dd>{snapshot.gateway.lastHeartbeat}</dd></div><div><dt>Signal quality</dt><dd>{snapshot.gateway.signalQuality}</dd></div><div><dt>Connected devices</dt><dd>{snapshot.gateway.connectedDevices}</dd></div><div><dt>Operational status</dt><dd>Healthy</dd></div></dl><button type="button" onClick={() => diagnostics()}><Stethoscope size={14} /> Run safe diagnostics</button></div></section>;
  return <section className="property-secondary-panel activity-full-panel" aria-labelledby="activity-heading"><div className="secondary-heading"><div><h2 id="activity-heading">Property Activity</h2><p>Recent system and administrator events for this property.</p></div><button type="button" onClick={() => announce('Activity export will be enabled with the Spring Boot reporting endpoint.')}><FileBarChart size={13} /> Export status</button></div><ActivityTable rows={snapshot.activities} /></section>;
}

function OperationalRail({ snapshot, open, close, panelRef, closeRef, onKeyDown, announce, onRestart, diagnostics }: { readonly snapshot: PropertyDetailsSnapshot; readonly open: boolean; readonly close: () => void; readonly panelRef: React.RefObject<HTMLElement | null>; readonly closeRef: React.RefObject<HTMLButtonElement | null>; readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; readonly announce: (message: string) => void; readonly onRestart: () => void; readonly diagnostics: () => void }) {
  const actions: readonly { readonly label: string; readonly icon: LucideIcon; readonly action: () => void }[] = [
    { label: 'Send Owner Message', icon: MessageSquare, action: () => announce(`Owner message composer prepared for ${snapshot.owner.name}. Backend delivery is not connected yet.`) },
    { label: 'Create Maintenance Ticket', icon: Wrench, action: () => announce(`Maintenance ticket draft created for ${snapshot.property.name}.`) },
    { label: 'Run Device Diagnostics', icon: Stethoscope, action: diagnostics },
    { label: 'Restart Gateway', icon: RotateCw, action: onRestart },
    { label: 'View Property Report', icon: Clipboard, action: () => announce('Property report preparation is queued through the secure reporting boundary.') },
  ];
  return <aside ref={panelRef} id="property-operational-context" className={`property-context ${open ? 'property-context--open' : ''}`} role={open ? 'dialog' : 'complementary'} aria-modal={open ? 'true' : undefined} aria-label="Property operational context" onKeyDown={onKeyDown}><button ref={closeRef} className="property-context-close" type="button" aria-label="Close property operational context" onClick={close}><X size={17} /></button>
    <section className="property-rail-card quick-actions"><h2>Quick Actions</h2>{actions.map(({ label, icon: Icon, action }) => <button key={label} type="button" onClick={action}><Icon size={13} />{label}</button>)}</section>
    <section className="property-rail-card owner-card"><h2>Contact Owner</h2><div><AdminCrop /><span><strong>{snapshot.owner.name}{snapshot.owner.tier && <em>VIP</em>}</strong><small>{snapshot.owner.email}</small><small>{snapshot.owner.phone}</small></span></div><button type="button" aria-label={`Prepare email to ${snapshot.owner.name}`} onClick={() => announce(`Email composer prepared for ${snapshot.owner.email}.`)}><Mail size={13} /></button></section>
    <section className="property-rail-card alerts-card"><header><h2>Recent Alerts</h2><button type="button" onClick={() => announce('All current property alerts are displayed.')}>View all</button></header><ul>{snapshot.alerts.map((alert) => <li key={alert.id} className={`alert-${alert.severity.toLowerCase()}`}><i /><span><strong>{alert.title}</strong><small>{alert.time}</small></span>{alert.detail && <em>{alert.detail}</em>}</li>)}</ul></section>
    <section className="property-rail-card readiness-card"><h2>Deployment Readiness</h2><div className="readiness-summary"><span style={{ '--readiness': `${snapshot.readiness.percent * 3.6}deg` } as React.CSSProperties}><b>{snapshot.readiness.percent}%</b><small>Ready</small></span><ul>{snapshot.readiness.checks.map((check) => <li key={check.label}><Check size={9} /><strong>{check.label}</strong><small>{check.value}</small></li>)}</ul></div><button type="button" onClick={() => announce(`${snapshot.property.name} readiness is ${snapshot.readiness.percent} percent.`)}>View Readiness Report ↗</button></section>
  </aside>;
}

function PropertyDetailsContent({ snapshot }: { readonly snapshot: PropertyDetailsSnapshot }) {
  const [activeTab, setActiveTab] = useState<PropertyTab>('Overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const { services } = useApplicationPlatform();
  const navigate = useNavigate();
  const contextToggleRef = useRef<HTMLButtonElement>(null);
  const contextCloseRef = useRef<HTMLButtonElement>(null);
  const contextPanelRef = useRef<HTMLElement>(null);
  const navigationToggleRef = useRef<HTMLButtonElement>(null);
  const navigationCloseRef = useRef<HTMLButtonElement>(null);
  const navigationPanelRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const announce = useCallback((message: string) => { setStatusMessage(message); window.setTimeout(() => setStatusMessage(''), 4200); }, []);
  const closeContext = useCallback(() => { setContextOpen(false); window.setTimeout(() => contextToggleRef.current?.focus(), 0); }, []);
  const closeNavigation = useCallback(() => { setSidebarOpen(false); window.setTimeout(() => navigationToggleRef.current?.focus(), 0); }, []);

  useEffect(() => { if (!contextOpen) return undefined; contextCloseRef.current?.focus(); const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); closeContext(); } }; document.addEventListener('keydown', escape, true); return () => document.removeEventListener('keydown', escape, true); }, [closeContext, contextOpen]);
  useEffect(() => { if (!sidebarOpen) return undefined; navigationCloseRef.current?.focus(); const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); closeNavigation(); } }; document.addEventListener('keydown', escape, true); return () => document.removeEventListener('keydown', escape, true); }, [closeNavigation, sidebarOpen]);

  const trapFocus = (event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null) => {
    if (event.key !== 'Tab' || !panel) return;
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'));
    const first = focusable[0]; const last = focusable.at(-1); if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
  };

  const selectTab = (nextIndex: number) => { const index = (nextIndex + tabs.length) % tabs.length; const tab = tabs[index]; if (!tab) return; setActiveTab(tab); window.setTimeout(() => tabRefs.current[index]?.focus(), 0); };
  const copyCode = async () => { try { if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable'); await navigator.clipboard.writeText(snapshot.property.code); announce(`Property code ${snapshot.property.code} copied.`); } catch { announce(`Could not copy ${snapshot.property.code}. Select the code and copy it manually.`); } };
  const diagnostics = useCallback(async (deviceInstanceId?: string) => { try { const response = await services.propertyDetails.runDiagnostics(snapshot.property.id, deviceInstanceId); announce(response.message); } catch (error: unknown) { announce(error instanceof Error ? error.message : 'Diagnostics could not be completed.'); } }, [announce, services.propertyDetails, snapshot.property.id]);
  const restartGateway = async () => { try { const response = await services.propertyDetails.restartGateway(snapshot.property.id); announce(response.message); } catch (error: unknown) { announce(error instanceof Error ? error.message : 'Gateway restart could not be queued.'); } };

  return <div className="executive-dashboard property-details-page">
    <button ref={navigationToggleRef} className="dashboard-mobile-menu" type="button" aria-label="Open navigation" aria-controls="property-mobile-navigation" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
    {sidebarOpen && <button type="button" className="dashboard-nav-scrim" aria-label="Close navigation" onClick={closeNavigation} />}
    <aside ref={navigationPanelRef} id="property-mobile-navigation" className={`dashboard-sidebar ${sidebarOpen ? 'dashboard-sidebar--open' : ''}`} role={sidebarOpen ? 'dialog' : undefined} aria-modal={sidebarOpen ? 'true' : undefined} aria-label={sidebarOpen ? 'Primary navigation menu' : undefined} onKeyDown={(event) => trapFocus(event, navigationPanelRef.current)}><div className="dashboard-brand"><CasahostWordmark /></div><button ref={navigationCloseRef} className="dashboard-sidebar-close" type="button" aria-label="Close navigation" onClick={closeNavigation}><X size={18} /></button><nav aria-label="Primary navigation">{navigation.map(({ label, icon: Icon, to }) => <NavLink key={label} to={to} onClick={() => setSidebarOpen(false)} className={label === 'Villas' ? 'active' : ''}><Icon size={16} strokeWidth={1.8} /><span>{label}</span></NavLink>)}</nav><button className="dashboard-collapse" type="button" onClick={() => announce('Compact navigation will be available with saved workspace preferences.')}><ChevronLeft size={15} /> Collapse</button></aside>

    <header className="dashboard-topbar"><h1>Property Details</h1><label className="global-search"><Search size={14} /><span className="sr-only">Search villas, clients, devices</span><input placeholder="Search villas, clients, devices…" /></label><button ref={contextToggleRef} className="dashboard-context-toggle" type="button" aria-label="Open property operational context" aria-controls="property-operational-context" aria-expanded={contextOpen} onClick={() => setContextOpen(true)}><PanelRightOpen size={17} /><span>Property</span><b>{snapshot.alerts.length}</b></button><button className="notification-button" type="button" aria-label="View active notifications" onClick={() => announce(`${snapshot.alerts.length} property alerts are ready for review.`)}><Bell size={18} /><span>{snapshot.alerts.length}</span></button><button className="admin-identity" type="button" onClick={() => announce('Administrator profile controls are available from Settings.')}><AdminCrop /><span><strong>Admin</strong><small>Casahost Admin</small></span><ChevronDown size={13} /></button></header>

    <main className="property-details-main"><div className="property-toolbar"><button type="button" onClick={() => void navigate('/admin/housings')}><ArrowLeft size={12} />Back to Villas</button><div><span className={`property-lifecycle property-lifecycle--${snapshot.property.lifecycleStatus.toLowerCase()}`}><i />{snapshot.property.lifecycleStatus === 'LIVE' ? 'Active' : snapshot.property.lifecycleStatus.replace('_', ' ')}</span><button type="button" onClick={() => announce('Property editing is available after the property-management endpoint is connected.')}><Pencil size={12} />Edit Property</button><div className="property-more"><button type="button" aria-label="More property actions" aria-expanded={moreOpen} onClick={() => setMoreOpen((current) => !current)}><MoreHorizontal size={15} /></button>{moreOpen && <div role="menu"><button type="button" role="menuitem" onClick={() => { setMoreOpen(false); announce('Property audit history is shown in the Activity tab.'); }}>View audit history</button><button type="button" role="menuitem" onClick={() => { setMoreOpen(false); announce('Property archival requires the future property-management endpoint.'); }}>Archive status</button></div>}</div></div></div>

      <section className="property-identity-card" aria-labelledby="property-name"><VillaCrop position={snapshot.property.imagePosition} className="property-hero" /><div className="property-identity-content"><div className="property-name-row"><h2 id="property-name">{snapshot.property.name}</h2>{snapshot.property.ownerTier && <em>VIP</em>}</div><span>Property Code</span><div className="property-code"><strong>{snapshot.property.code}</strong><button type="button" aria-label={`Copy property code ${snapshot.property.code}`} onClick={() => void copyCode()}><Copy size={12} /></button></div><dl className="property-owner-location"><div><dt>Owner</dt><dd>{snapshot.property.ownerName}{snapshot.property.ownerTier && <em>VIP</em>}</dd></div><div><dt>Location</dt><dd>{snapshot.property.location}<MapPin size={10} /></dd></div></dl><dl className="property-facts"><div><dt>Contract Tier</dt><dd>{snapshot.property.contractTier}</dd></div><div><dt>Rooms</dt><dd>{snapshot.property.rooms} Rooms</dd></div><div><dt>Connected Devices</dt><dd>{snapshot.property.onlineDevices} / {snapshot.property.totalDevices}</dd></div><div><dt>Gateway Status</dt><dd className="healthy-text"><i />Online</dd></div><div><dt>Service Plan</dt><dd><ShieldCheck size={11} />{snapshot.property.servicePlan}</dd></div></dl></div></section>

      {snapshot.property.lifecycleStatus === 'IN_SETUP' && (
        <div style={{ background: '#FFF4ED', border: '1.5px solid #FF5A0A', borderRadius: 10, padding: '16px 20px', marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#17191d' }}>Property Onboarding & Technical Setup Incomplete</h3>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#717784' }}>Complete room allocation, controller node provisioning, device commissioning, and technical bindings to enable live property operations.</p>
          </div>
          <button
            type="button"
            onClick={() => void navigate(`/admin/housings/${snapshot.property.id}/onboarding/rooms`)}
            style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 8, padding: '10px 18px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
          >
            Continue Setup →
          </button>
        </div>
      )}

      <section className="property-kpi-grid" aria-label="Property key performance indicators">{snapshot.kpis.map((kpi) => <KpiCard key={kpi.id} kpi={kpi} />)}</section>

      <div className="property-tabs-scroll" role="region" aria-label="Property details sections" tabIndex={0}><div className="property-tabs" role="tablist" aria-label="Property details">{tabs.map((tab, index) => <button ref={(node) => { tabRefs.current[index] = node; }} key={tab} type="button" role="tab" id={`property-tab-${tab.toLowerCase()}`} aria-selected={activeTab === tab} aria-controls="property-tabpanel" tabIndex={activeTab === tab ? 0 : -1} onClick={() => setActiveTab(tab)} onKeyDown={(event) => { if (event.key === 'ArrowRight') { event.preventDefault(); selectTab(index + 1); } else if (event.key === 'ArrowLeft') { event.preventDefault(); selectTab(index - 1); } else if (event.key === 'Home') { event.preventDefault(); selectTab(0); } else if (event.key === 'End') { event.preventDefault(); selectTab(tabs.length - 1); } }}>{tab}</button>)}</div></div>
      <div id="property-tabpanel" role="tabpanel" aria-labelledby={`property-tab-${activeTab.toLowerCase()}`} className="property-tabpanel"><TabContent tab={activeTab} snapshot={snapshot} announce={announce} diagnostics={(id) => void diagnostics(id)} /></div>
    </main>

    {contextOpen && <button type="button" className="dashboard-context-scrim" aria-label="Dismiss property operational context" onClick={closeContext} />}
    <OperationalRail snapshot={snapshot} open={contextOpen} close={closeContext} panelRef={contextPanelRef} closeRef={contextCloseRef} onKeyDown={(event) => trapFocus(event, contextPanelRef.current)} announce={announce} onRestart={() => setRestartOpen(true)} diagnostics={() => void diagnostics()} />
    <footer className="dashboard-footer"><span>© 2025 Casahost. All rights reserved.</span><span>Casahost Admin v2.4.0</span><button type="button" onClick={() => announce(`${snapshot.property.name} data refreshed just now.`)}><span>Data updated 2 mins ago</span><RefreshCw size={11} /></button></footer>
    <div className={`dashboard-toast ${statusMessage ? 'dashboard-toast--visible' : ''}`} role="status" aria-live="polite">{statusMessage}</div>
    <ConfirmDialog open={restartOpen} onOpenChange={setRestartOpen} title="Restart property gateway?" description="This queues a restart through the backend service boundary. CASAHOST Admin never connects directly to the gateway or exposes its credentials." onConfirm={() => void restartGateway()} />
  </div>;
}

export function PropertyDetailsPage() {
  const { houseId = '' } = useParams();
  const query = usePropertyDetailsQuery(houseId);
  if (!houseId) return <PropertyError notFound message="A property identifier is required." retry={() => undefined} />;
  if (query.isPending) return <PropertySkeleton />;
  if (query.isError) { const message = query.error instanceof Error ? query.error.message : 'Unable to load property data.'; return <PropertyError notFound={message.toLowerCase().includes('not found')} message={message} retry={() => void query.refetch()} />; }
  return <PropertyDetailsContent snapshot={query.data} />;
}
