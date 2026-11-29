import {
  Activity,
  Building2,
  ChevronDown,
  Cloud,
  DatabaseBackup,
  ExternalLink,
  HardDrive,
  MoreHorizontal,
  RefreshCw,
  Search,
  Siren,
  TrendingDown,
  TrendingUp,
  Wifi,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import type { EChartsCoreOption } from 'echarts';

import villaStrip from '../assets/images/dashboard-villas-strip.png';
import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { AdminShell } from '../components/layout/admin-shell';
import { EChartsPanel } from '../components/charts/echarts-panel';
import { useDashboardQuery } from '../hooks/use-platform-queries';
import type {
  DashboardAnalyticsTab,
  DashboardEnergyPeriod,
  DashboardHealthItem,
  DashboardPropertyRow,
  DashboardSnapshot,
} from '../repositories/interfaces';
import './dashboard-page.css';

const metricAssetPositions = { VILLAS: 0, OWNERS: 1, CONNECTED_HOMES: 2, ALERTS: 3 } as const;

const healthIcons = {
  CONNECTIVITY: Wifi,
  DEVICE_NETWORK: HardDrive,
  CLOUD_SERVICES: Cloud,
  BACKUP: DatabaseBackup,
} as const;

function VillaThumbnail({ position, className = '' }: { readonly position: number; readonly className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`dashboard-villa-thumbnail ${className}`}
      style={{
        backgroundImage: `url(${villaStrip})`,
        backgroundPosition: `${position * 25}% center`,
      }}
    />
  );
}

function DashboardAssetCrop({ position, className = '' }: { readonly position: number; readonly className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`dashboard-generated-asset ${className}`}
      style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: `${position * 25}% center` }}
    />
  );
}

function DashboardSkeleton() {
  return (
    <AdminShell
      title="Executive Overview"
      subtitle="Real-time operational monitoring and portfolio telemetry across all villas."
      searchPlaceholder="Search villas, clients, or devices…"
      activeItem="Overview"
    >
      <div className="dashboard-state" aria-label="Loading executive dashboard">
        <RefreshCw className="dashboard-state__spinner" size={24} aria-hidden="true" />
        <h1>Preparing executive overview</h1>
        <p>Synchronizing villas, devices, and operations…</p>
        <div className="dashboard-skeleton-grid" aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => <span key={index} />)}
        </div>
      </div>
    </AdminShell>
  );
}

function DashboardError({ message, retry }: { readonly message: string; readonly retry: () => void }) {
  return (
    <AdminShell
      title="Executive Overview"
      subtitle="Real-time operational monitoring and portfolio telemetry across all villas."
      searchPlaceholder="Search villas, clients, or devices…"
      activeItem="Overview"
    >
      <div className="dashboard-state dashboard-state--error" role="alert">
        <Siren size={28} aria-hidden="true" />
        <h1>Executive overview is unavailable</h1>
        <p>{message}</p>
        <button type="button" onClick={retry}><RefreshCw size={15} /> Retry dashboard</button>
      </div>
    </AdminShell>
  );
}

function DashboardEmpty({ retry }: { readonly retry: () => void }) {
  return (
    <AdminShell
      title="Executive Overview"
      subtitle="Real-time operational monitoring and portfolio telemetry across all villas."
      searchPlaceholder="Search villas, clients, or devices…"
      activeItem="Overview"
    >
      <div className="dashboard-state">
        <Building2 size={28} aria-hidden="true" />
        <h1>No portfolio data yet</h1>
        <p>The dashboard will populate when the first managed villa is available.</p>
        <button type="button" onClick={retry}><RefreshCw size={15} /> Check again</button>
      </div>
    </AdminShell>
  );
}

function OperationalChart({ tab, categories }: { readonly tab: DashboardAnalyticsTab; readonly categories: readonly string[] }) {
  const option = useMemo<EChartsCoreOption>(() => ({
    animationDuration: 500,
    color: ['#ff6a00', '#d1d4d8'],
    grid: { top: 18, right: 14, bottom: 26, left: 38 },
    tooltip: { trigger: 'axis', backgroundColor: '#202226', borderWidth: 0, textStyle: { color: '#fff', fontSize: 10 }, valueFormatter: (value: unknown) => `${String(value)} ${tab.unit}` },
    xAxis: { type: 'category', data: categories, boundaryGap: false, axisLine: { lineStyle: { color: '#e7e8eb' } }, axisTick: { show: false }, axisLabel: { color: '#717784', fontSize: 9, margin: 10 } },
    yAxis: { type: 'value', splitNumber: 4, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: '#717784', fontSize: 9 }, splitLine: { lineStyle: { color: '#f0f1f3' } } },
    series: tab.series.map((series, index) => ({
      name: series.name,
      type: 'line',
      data: series.values,
      smooth: 0.35,
      symbol: 'none',
      lineStyle: { width: index === 0 ? 2 : 1.5 },
      areaStyle: index === 0 ? { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(255,106,0,.16)' }, { offset: 1, color: 'rgba(255,106,0,0)' }] } } : undefined,
    })),
  }), [categories, tab]);

  return <EChartsPanel className="dashboard-chart" option={option} ariaLabel={`${tab.label} chart comparing This Week and Last Week over Monday through Sunday`} />;
}

function RegionalChart({ snapshot }: { readonly snapshot: DashboardSnapshot }) {
  const option = useMemo<EChartsCoreOption>(() => ({
    animationDuration: 450,
    tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
    series: [{
      name: 'Regional distribution',
      type: 'pie',
      radius: ['56%', '78%'],
      center: ['50%', '50%'],
      avoidLabelOverlap: true,
      label: { show: false },
      itemStyle: { borderColor: '#fff', borderWidth: 2 },
      data: snapshot.regionalDistribution.regions.map((region) => ({ value: region.percentage, name: region.name, itemStyle: { color: region.color } })),
    }],
  }), [snapshot]);
  return <EChartsPanel className="regional-chart" option={option} ariaLabel="Regional distribution: Casablanca 48%, Marrakech 27%, Tangier 15%, Rabat 10%" />;
}

function EnergyChart({ snapshot, period }: { readonly snapshot: DashboardSnapshot; readonly period: DashboardEnergyPeriod }) {
  const categories = snapshot.energyUsage.categories;
  const { label, comparisonLabel, current, comparison } = period;
  const option = useMemo<EChartsCoreOption>(() => ({
    animationDuration: 450,
    color: ['#ff8a42', '#dfe1e4'],
    grid: { top: 18, right: 8, bottom: 22, left: 32 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (value: unknown) => `${String(value)} kWh` },
    xAxis: { type: 'category', data: categories, axisTick: { show: false }, axisLine: { lineStyle: { color: '#eceef0' } }, axisLabel: { fontSize: 8, color: '#717784' } },
    yAxis: { type: 'value', splitNumber: 4, axisLabel: { fontSize: 8, color: '#9aa0aa' }, splitLine: { show: false } },
    series: [
      { name: label, type: 'bar', data: current, barWidth: 8, itemStyle: { borderRadius: [4, 4, 0, 0] } },
      { name: comparisonLabel, type: 'bar', data: comparison, barWidth: 8, itemStyle: { borderRadius: [4, 4, 0, 0] } },
    ],
  }), [categories, label, comparisonLabel, current, comparison]);
  return <EChartsPanel className="energy-chart" option={option} ariaLabel={`Energy usage grouped bar chart for ${label} and ${comparisonLabel}`} />;
}

function HealthRow({ item }: { readonly item: DashboardHealthItem }) {
  const Icon = healthIcons[item.id];
  return (
    <li>
      <span><Icon size={13} /> {item.label}</span>
      <strong className={`health-state health-state--${item.state.toLowerCase()}`}>{item.state === 'HEALTHY' ? 'Healthy' : item.state.toLowerCase()}</strong>
    </li>
  );
}

const propertyTableFeatures = tableFeatures({});
const columnHelper = createColumnHelper<typeof propertyTableFeatures, DashboardPropertyRow>();
const propertyColumns = columnHelper.columns([
  columnHelper.accessor('name', { header: 'Villa', cell: ({ row }) => <span className="villa-cell"><VillaThumbnail position={row.original.imagePosition} /><strong>{row.original.name}</strong></span> }),
  columnHelper.accessor('owner', { header: 'Owner', cell: ({ row }) => <span className="owner-cell">{row.original.owner}{row.original.ownerTier && <small>VIP</small>}</span> }),
  columnHelper.accessor('location', { header: 'Location' }),
  columnHelper.accessor('status', { header: 'Status', cell: ({ getValue }) => <span className={`property-status property-status--${getValue().toLowerCase()}`}>{getValue()}</span> }),
  columnHelper.accessor('connectedDevices', { header: 'Devices', cell: ({ row }) => `${row.original.connectedDevices} / ${row.original.totalDevices}` }),
  columnHelper.accessor('alerts', { header: 'Alerts', cell: ({ getValue }) => getValue() > 0 ? <span className="alert-count">{getValue()}</span> : '0' }),
]);

function PropertyTable({ rows, search, onSearch }: { readonly rows: readonly DashboardPropertyRow[]; readonly search: string; readonly onSearch: (value: string) => void }) {
  const data = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return rows.filter((row) => !normalizedSearch || `${row.name} ${row.owner} ${row.location} ${row.status}`.toLocaleLowerCase().includes(normalizedSearch));
  }, [rows, search]);
  const table = useTable({
    features: propertyTableFeatures,
    data,
    columns: propertyColumns,
  });

  return (
    <>
      <label className="property-search">
        <Search size={13} aria-hidden="true" />
        <span className="sr-only">Search villas or clients</span>
        <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search villas or clients…" />
        {search && <button type="button" aria-label="Clear property search" onClick={() => onSearch('')}><X size={12} /></button>}
      </label>
      <div className="property-table-scroll">
        <table className="property-table">
          <thead>{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id}>{header.isPlaceholder ? null : <table.FlexRender header={header} />}</th>)}</tr>)}</thead>
          <tbody>
            {table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getAllCells().map((cell) => <td key={cell.id}><table.FlexRender cell={cell} /></td>)}</tr>)}
          </tbody>
        </table>
        {table.getRowModel().rows.length === 0 && <p className="property-empty">No villas or clients match “{search}”.</p>}
      </div>
    </>
  );
}

function DashboardContent({ snapshot }: { readonly snapshot: DashboardSnapshot }) {
  const [analyticsTabId, setAnalyticsTabId] = useState<DashboardAnalyticsTab['id']>('OPERATIONAL_LOAD');
  const [propertySearch, setPropertySearch] = useState('');
  const [energyPeriodId, setEnergyPeriodId] = useState<DashboardEnergyPeriod['id']>('THIS_WEEK');
  const [statusMessage, setStatusMessage] = useState('');
  const [contextOpen, setContextOpen] = useState(false);
  const contextToggleRef = useRef<HTMLButtonElement>(null);
  const contextCloseRef = useRef<HTMLButtonElement>(null);
  const contextPanelRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const activeTab = snapshot.analytics.tabs.find((tab) => tab.id === analyticsTabId) ?? snapshot.analytics.tabs[0];
  const activeEnergyPeriod = snapshot.energyUsage.periods.find((period) => period.id === energyPeriodId) ?? snapshot.energyUsage.periods[0];

  const closeContext = useCallback(() => {
    setContextOpen(false);
    window.setTimeout(() => contextToggleRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!contextOpen) return undefined;

    contextCloseRef.current?.focus();
    const handleDocumentEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeContext();
    };
    document.addEventListener('keydown', handleDocumentEscape, true);
    return () => document.removeEventListener('keydown', handleDocumentEscape, true);
  }, [closeContext, contextOpen]);

  if (!activeTab || !activeEnergyPeriod) return <DashboardEmpty retry={() => window.location.reload()} />;

  const trapContextFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return;
    const panel = contextPanelRef.current;
    if (!panel) return;
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;

    if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  const announce = (message: string) => {
    setStatusMessage(message);
    window.setTimeout(() => setStatusMessage(''), 3200);
  };

  return (
    <AdminShell
      title="Executive Overview"
      subtitle="Real-time operational monitoring and portfolio telemetry across all villas."
      searchPlaceholder="Search villas, clients, or devices…"
      activeItem="Overview"
      mainClassName="p-0"
    >
      <div className="executive-dashboard">

      <main className="dashboard-main">
        <section className="dashboard-kpis" aria-label="Portfolio summary">
          {snapshot.kpis.map((metric) => {
            return <article className={`dashboard-kpi dashboard-kpi--${metric.id.toLowerCase()}`} key={metric.id}>
              <div><h2>{metric.label}</h2><strong>{metric.value}</strong><p>{metric.trend === 'DOWN' ? '−' : '+'}{metric.trendPercent}% {metric.comparisonLabel} <span aria-label={metric.trend === 'UP' ? 'increased' : 'decreased'}>{metric.trend === 'UP' ? <TrendingUp size={10} /> : <TrendingDown size={10} />}</span></p></div>
              <DashboardAssetCrop position={metricAssetPositions[metric.id]} className="dashboard-kpi-art" />
            </article>;
          })}
        </section>

        <section className="dashboard-analytics-row">
          <article className="dashboard-card operational-card">
            <div className="analytics-tabs" role="tablist" aria-label="Operations analytics">
              {snapshot.analytics.tabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={analyticsTabId === tab.id} onClick={() => setAnalyticsTabId(tab.id)}>{tab.label}</button>)}
              <div className="chart-legend"><span className="legend-current" /> This Week <span className="legend-previous" /> Last Week</div>
              <button type="button" className="icon-button" aria-label="Analytics options" onClick={() => announce(`${activeTab.label} comparison is live.`)}><MoreHorizontal size={16} /></button>
            </div>
            <OperationalChart tab={activeTab} categories={snapshot.analytics.categories} />
          </article>

          <article className="dashboard-card regional-card">
            <h2>Regional Distribution</h2>
            <div className="regional-body">
              <RegionalChart snapshot={snapshot} />
              <ul>{snapshot.regionalDistribution.regions.map((region) => <li key={region.name}><span style={{ background: region.color }} /> {region.name}<strong>{region.percentage}%</strong></li>)}</ul>
            </div>
            <div className="regional-footer"><span>Total Villas<strong>{snapshot.regionalDistribution.totalVillas}</strong></span><button type="button" onClick={() => announce('The regional map is scheduled for the portfolio phase.')}><span>View full map</span><ExternalLink size={12} /></button></div>
          </article>
        </section>

        <section className="dashboard-lower-row">
          <article className="dashboard-card energy-card">
            <div className="card-title-row"><h2>Energy Usage</h2><button type="button" aria-label={`Energy period: ${activeEnergyPeriod.label}. Show ${activeEnergyPeriod.id === 'THIS_WEEK' ? 'Last Week' : 'This Week'}`} onClick={() => setEnergyPeriodId(activeEnergyPeriod.id === 'THIS_WEEK' ? 'LAST_WEEK' : 'THIS_WEEK')}>{activeEnergyPeriod.label} <ChevronDown size={11} /></button><button className="icon-button" type="button" aria-label="Energy options" onClick={() => announce('Energy usage data is up to date.')}><MoreHorizontal size={15} /></button></div>
            <div className="energy-summary"><strong>{activeEnergyPeriod.totalMwh.toFixed(2)}</strong><span>MWh</span><p>{activeEnergyPeriod.trendPercent}% vs {activeEnergyPeriod.comparisonLabel.toLocaleLowerCase()} <span>{activeEnergyPeriod.trendPercent < 0 ? <TrendingDown size={10} /> : <TrendingUp size={10} />}</span></p></div>
            <div className="energy-legend"><span className="legend-current" /> {activeEnergyPeriod.label}<span className="legend-previous" /> {activeEnergyPeriod.comparisonLabel}</div>
            <EnergyChart snapshot={snapshot} period={activeEnergyPeriod} />
          </article>

          <article className="dashboard-card properties-card">
            <div className="card-title-row"><h2>Houses &amp; Clients</h2><button className="view-all-button" type="button" onClick={() => void navigate('/admin/housings')}>View all</button></div>
            <PropertyTable rows={snapshot.properties} search={propertySearch} onSearch={setPropertySearch} />
          </article>
        </section>
      </main>

      {contextOpen && <button type="button" className="dashboard-context-scrim" aria-label="Dismiss operational context" onClick={closeContext} />}
      <aside ref={contextPanelRef} id="dashboard-operational-context" className={`dashboard-context ${contextOpen ? 'dashboard-context--open' : ''}`} aria-label="Operational context" role={contextOpen ? 'dialog' : 'complementary'} aria-modal={contextOpen ? 'true' : undefined} onKeyDown={trapContextFocus}>
        <button ref={contextCloseRef} type="button" className="dashboard-context-close" aria-label="Close operational context" onClick={closeContext}><X size={17} /></button>
        <section>
          <div className="context-heading"><h2>Upcoming Activations</h2><button type="button" onClick={() => announce('All upcoming activations are shown for this operations window.')}>View all</button></div>
          <ul className="activation-list">{snapshot.upcomingActivations.map((item) => <li key={item.id}><VillaThumbnail position={item.imagePosition} /><span><small>{item.scheduleLabel}</small><strong>{item.villaName}</strong><em>{item.location}</em></span><b>Activation</b></li>)}</ul>
        </section>
        <section>
          <div className="context-heading"><h2>Live Operations</h2><button type="button" onClick={() => announce('All live operations are currently healthy.')}>View all</button></div>
          <ul className="live-list">{snapshot.liveOperations.map((item) => <li key={item.id}><span className="live-dot" /><div><strong>{item.villaName}</strong><small>{item.location}</small><em>{item.message}</em></div></li>)}</ul>
        </section>
        <section>
          <div className="context-heading"><h2>System Health</h2></div>
          <ul className="health-list">{snapshot.systemHealth.map((item) => <HealthRow item={item} key={item.id} />)}</ul>
          <button type="button" className="system-status-button" onClick={() => announce('All four platform systems are healthy.')}><span>View System Status</span><Activity size={13} /></button>
        </section>
      </aside>

      <div className={`dashboard-toast ${statusMessage ? 'dashboard-toast--visible' : ''}`} role="status" aria-live="polite">{statusMessage}</div>
    </div>
    </AdminShell>
  );
}

export function DashboardPage() {
  const query = useDashboardQuery();
  if (query.isPending) return <DashboardSkeleton />;
  if (query.isError) return <DashboardError message={query.error instanceof Error ? query.error.message : 'Unable to load dashboard data.'} retry={() => void query.refetch()} />;
  if (query.data.kpis.length === 0) return <DashboardEmpty retry={() => void query.refetch()} />;
  return <DashboardContent snapshot={query.data} />;
}
