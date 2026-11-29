import { zodResolver } from '@hookform/resolvers/zod';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { flexRender } from '@tanstack/react-table';
import { getCoreRowModel, useLegacyTable, type LegacyColumnDef } from '@tanstack/react-table/legacy';
import {
  AlertTriangle, ArrowUpRight, Boxes, CheckCircle2, CircleGauge,
  Edit, Eye, ListFilter, PackageCheck, Plus, RefreshCw,
  Search, Settings, ShieldCheck, SlidersHorizontal, Trash2, Wifi, X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import deviceProductGrid from '../assets/images/device-inventory-product-grid.png';
import { EChartsPanel } from '../components/charts/echarts-panel';
import { AdminShell } from '../components/layout/admin-shell';
import { ActionsDropdown } from '../components/ui/actions-dropdown';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { Drawer } from '../components/ui/overlays';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import { useDeviceInventoryDashboardQuery } from '../hooks/use-platform-queries';
import {
  RepositoryError,
  type DeviceInventoryDashboardFilters,
  type DeviceInventoryDashboardSnapshot,
  type DeviceInventoryRecord,
  type InventoryCatalogModel,
  type InventoryPhysicalUnit,
} from '../repositories/interfaces';
import type { DeviceCategory } from '../types/domain';
import './device-inventory-page.css';
import { HardwareInventoryPage } from './hardware-inventory-page';

const categoryLabels: Partial<Record<DeviceCategory, string>> = { SECURITY: 'Security', CLIMATE: 'Climate', LIGHTING: 'Lighting', SAFETY: 'Safety', COMFORT: 'Comfort', GATEWAY: 'Gateway', SENSORS: 'Sensors' };
const statusLabels = { AVAILABLE: 'In Stock', RESERVED: 'Reserved', ALLOCATED: 'Installed', ATTENTION: 'Maintenance', RMA: 'RMA', RETIRED: 'Retired' } as const;

function ProductCrop({ position, className = '' }: { readonly position: number; readonly className?: string }) {
  const column = position % 4; const row = Math.floor(position / 4);
  return <span aria-hidden="true" className={`inventory-product ${className}`} style={{ backgroundImage: `url(${deviceProductGrid})`, backgroundPosition: `${column * 33.333}% ${row * 33.333}%` }} />;
}

function StateView({ error, retry }: { readonly error?: unknown; readonly retry?: () => void }) {
  return (
    <AdminShell
      title="Device Inventory"
      subtitle="Manage serialized hardware assets, lifecycle status, and Controller Node deployment."
      searchPlaceholder="Search hardware assets, models, serials, or properties…"
      activeItem="Devices"
    >
      <div
        className="inventory-state-loading"
        aria-label={error ? 'Device inventory error' : 'Loading device inventory'}
        style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
        role={error ? 'alert' : 'status'}
      >
        {error ? (
          <AlertTriangle size={28} style={{ color: '#ef4444' }} />
        ) : (
          <RefreshCw size={28} style={{ animation: 'spin 1s linear infinite', color: '#ff5a0a' }} />
        )}
        <h2 style={{ fontSize: 14, fontWeight: 700, margin: '12px 0 4px', color: '#17191d' }}>
          {error ? 'Device Inventory Unavailable' : 'Loading Device Inventory'}
        </h2>
        <p style={{ fontSize: 11, color: '#6b7280', margin: 0 }}>
          {error instanceof Error ? error.message : error ? 'The inventory service could not be reached.' : 'Fetching physical hardware assets, catalog models, and allocation readiness…'}
        </p>
        {retry && (
          <button
            type="button"
            onClick={retry}
            style={{
              marginTop: 16,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 6,
              border: '1px solid #e6e8ec',
              background: '#ffffff',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={13} /> Retry inventory
          </button>
        )}
      </div>
    </AdminShell>
  );
}

function Filters({ snapshot, filters, setFilters, close }: { readonly snapshot: DeviceInventoryDashboardSnapshot; readonly filters: DeviceInventoryDashboardFilters; readonly setFilters: (value: DeviceInventoryDashboardFilters) => void; readonly close?: () => void }) {
  const rooms = snapshot.properties.find((property) => property.id === filters.propertyId)?.rooms ?? snapshot.properties.flatMap((property) => property.rooms);
  const update = (key: keyof DeviceInventoryDashboardFilters, value: string) => setFilters({ ...filters, [key]: value || undefined, ...(key === 'propertyId' ? { roomId: undefined } : {}) });
  return <div className="inventory-filters">
    <label><span>Property</span><select aria-label="Property filter" value={filters.propertyId ?? ''} onChange={(event) => update('propertyId', event.target.value)}><option value="">All Properties</option>{snapshot.properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}</select></label>
    <label><span>Room</span><select aria-label="Room filter" value={filters.roomId ?? ''} onChange={(event) => update('roomId', event.target.value)}><option value="">All Rooms</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
    <label><span>Device Type</span><select aria-label="Device category filter" value={filters.category ?? ''} onChange={(event) => update('category', event.target.value)}><option value="">All Types</option>{Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label><span>Status</span><select aria-label="Inventory status filter" value={filters.status ?? ''} onChange={(event) => update('status', event.target.value)}><option value="">All Statuses</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label><span>Stock Type</span><select aria-label="Stock condition filter" value={filters.condition ?? ''} onChange={(event) => update('condition', event.target.value)}><option value="">All Stock</option><option value="NEW">New</option><option value="REFURBISHED">Refurbished</option><option value="USED">Used</option><option value="DAMAGED">Damaged</option></select></label>
    {close && <div className="inventory-filter-actions"><button type="button" onClick={() => setFilters({})}>Clear all</button><button type="button" onClick={close}>Apply filters</button></div>}
  </div>;
}

const pairSchema = z.object({ modelId: z.string().min(1, 'Choose a supported model.'), serialNumber: z.string().trim().min(5, 'Use at least 5 characters.').max(64, 'Serial numbers are limited to 64 characters.').regex(/^[A-Za-z0-9:_-]+$/, 'Use letters, numbers, colons and hyphens only.'), hardwareType: z.enum(['RASPBERRY_PI', 'ESP32', 'CASAHOST_BOX', 'GATEWAY', 'RELAY_MODULE', 'IR_BLASTER', 'SENSOR_MODULE']), assetName: z.string().trim().max(255).optional(), manufacturer: z.string().trim().max(150).optional(), macAddress: z.string().trim().regex(/^$|^(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/, 'Use AA:BB:CC:DD:EE:FF format.').optional(), firmwareVersion: z.string().trim().max(100).optional(), hardwareRevision: z.string().trim().max(100).optional(), notes: z.string().trim().max(2000).optional(), purchaseDate: z.string().optional(), vendor: z.string().trim().max(150).optional(), purchaseReference: z.string().trim().max(150).optional(), cost: z.string().optional(), condition: z.enum(['NEW', 'REFURBISHED', 'USED', 'DAMAGED']), warehouseLocation: z.string().trim().min(3, 'Enter a warehouse location.').max(64), pairingIntent: z.enum(['DRAFT', 'REQUESTED', 'READY']) });
type PairValues = z.infer<typeof pairSchema>;

function PairDialog({ open, onOpenChange, models, announce }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly models: readonly InventoryCatalogModel[]; readonly announce: (message: string) => void }) {
  const { services } = useApplicationPlatform(); const queryClient = useQueryClient();
  const form = useForm<PairValues>({ resolver: zodResolver(pairSchema), defaultValues: { modelId: '', serialNumber: '', hardwareType: 'RASPBERRY_PI', assetName: '', manufacturer: '', macAddress: '', firmwareVersion: '', hardwareRevision: '', notes: '', purchaseDate: '', vendor: '', purchaseReference: '', cost: undefined, condition: 'NEW', warehouseLocation: 'WH-A1-B1', pairingIntent: 'DRAFT' } });
  const mutation = useMutation({ mutationFn: services.deviceInventoryDashboard.registerDevice, onSuccess: async (_, values) => { await queryClient.invalidateQueries({ queryKey: ['device-inventory-dashboard'] }); announce(`${values.serialNumber.trim().toUpperCase()} registered as warehouse hardware. No direct device handshake was attempted.`); form.reset(); onOpenChange(false); }, onError: (error: Error) => { if (error instanceof RepositoryError && error.code === 'CONFLICT') form.setError('serialNumber', { message: error.message }, { shouldFocus: true }); else form.setError('root', { message: error.message }); } });
  const errors = form.formState.errors;
  const submit = form.handleSubmit((values) => mutation.mutate({ ...values, cost: values.cost ? Number(values.cost) : undefined, serialNumber: values.serialNumber.trim().toUpperCase(), warehouseLocation: values.warehouseLocation.trim() }));
  return <Dialog.Root open={open} onOpenChange={(value) => { onOpenChange(value); if (!value) form.reset(); }}><Dialog.Portal><Dialog.Overlay className="inventory-overlay" /><Dialog.Content className="inventory-dialog" aria-label="Add Hardware Asset" aria-describedby="pair-description"><header><div><Dialog.Title>Add Hardware Asset</Dialog.Title><Dialog.Description id="pair-description">Register physical hardware in CASAHOST inventory. Deployment is completed from Controller Nodes.</Dialog.Description></div><Dialog.Close aria-label="Close Add Hardware Asset"><X size={16} /></Dialog.Close></header><div className="inventory-boundary"><ShieldCheck size={16} /><p><strong>Secure backend boundary</strong> Electron records the asset only. It never connects to MQTT, a gateway, or the physical device.</p></div><form onSubmit={(event) => void submit(event)}>
    <div className="inventory-form-grid"><label><span>Asset name</span><input autoFocus placeholder="e.g. Bedroom Controller A1" {...form.register('assetName')} /></label><label><span>Hardware type</span><select {...form.register('hardwareType')}><option value="RASPBERRY_PI">Raspberry Pi</option><option value="ESP32">ESP32</option><option value="CASAHOST_BOX">CASAHOST Box</option><option value="GATEWAY">Gateway</option><option value="RELAY_MODULE">Relay module</option><option value="IR_BLASTER">IR blaster</option><option value="SENSOR_MODULE">Sensor module</option></select></label></div>
    <label><span>Model</span><select aria-invalid={Boolean(errors.modelId)} {...form.register('modelId')}><option value="">Choose model</option>{models.map((model) => <option key={model.id} value={model.id}>{model.displayName} · {model.modelCode || 'Unspecified'}</option>)}</select>{errors.modelId && <em role="alert">{errors.modelId.message}</em>}</label>
    <div className="inventory-form-grid"><label><span>Manufacturer</span><input {...form.register('manufacturer')} /></label><label><span>Serial / Hardware UID</span><input placeholder="Example: RPI-0044" aria-invalid={Boolean(errors.serialNumber)} {...form.register('serialNumber')} />{errors.serialNumber && <em role="alert">{errors.serialNumber.message}</em>}</label></div>
    <div className="inventory-form-grid"><label><span>MAC address</span><input placeholder="AA:BB:CC:DD:EE:FF" {...form.register('macAddress')} />{errors.macAddress && <em role="alert">{errors.macAddress.message}</em>}</label><label><span>Firmware version</span><input {...form.register('firmwareVersion')} /></label></div>
    <div className="inventory-form-grid"><label><span>Hardware revision</span><input {...form.register('hardwareRevision')} /></label><label><span>Status</span><select disabled {...form.register('condition')}><option value="NEW">In stock (new asset)</option></select></label></div>
    <label><span>Notes</span><textarea rows={2} {...form.register('notes')} /></label>
    <div className="inventory-form-grid"><label><span>Purchase date</span><input type="date" {...form.register('purchaseDate')} /></label><label><span>Supplier / Vendor</span><input {...form.register('vendor')} /></label></div>
    <div className="inventory-form-grid"><label><span>Purchase reference</span><input {...form.register('purchaseReference')} /></label><label><span>Cost</span><input type="number" min="0" step="0.01" {...form.register('cost')} /></label></div>
    <input type="hidden" {...form.register('warehouseLocation')} /><input type="hidden" {...form.register('pairingIntent')} />{errors.root && <em role="alert">{errors.root.message}</em>}<footer><Dialog.Close type="button">Cancel</Dialog.Close><button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save Asset'}</button></footer>
  </form></Dialog.Content></Dialog.Portal></Dialog.Root>;
}

function AllocationDialog({ unit, snapshot, onOpenChange, announce }: { readonly unit: InventoryPhysicalUnit | null; readonly snapshot: DeviceInventoryDashboardSnapshot; readonly onOpenChange: (open: boolean) => void; readonly announce: (message: string) => void }) {
  const { services } = useApplicationPlatform(); const queryClient = useQueryClient(); const firstProperty = snapshot.properties[0];
  const [propertyId, setPropertyId] = useState(firstProperty?.id ?? ''); const [roomId, setRoomId] = useState(firstProperty?.rooms[0]?.id ?? '');
  const property = snapshot.properties.find((candidate) => candidate.id === propertyId);
  const mutation = useMutation({ mutationFn: services.deviceInventoryDashboard.reserveUnit, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['device-inventory-dashboard'] }); announce(`Unit ${unit?.serialNumber} reserved. Owner command permissions remain unchanged.`); onOpenChange(false); }, onError: (error: Error) => announce(error.message) });
  return <Dialog.Root open={Boolean(unit)} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="inventory-overlay" /><Dialog.Content className="inventory-dialog inventory-dialog--small"><header><div><Dialog.Title>Reserve device unit</Dialog.Title><Dialog.Description>Reserve physical stock for a client property and room. This does not grant owner commands.</Dialog.Description></div><Dialog.Close aria-label="Close reservation"><X size={16} /></Dialog.Close></header><div className="inventory-unit-callout"><PackageCheck size={17} /><span><strong>{unit?.serialNumber}</strong><small>AVAILABLE · warehouse stock</small></span></div><label><span>Client property</span><select value={propertyId} onChange={(event) => { const next = snapshot.properties.find((candidate) => candidate.id === event.target.value); setPropertyId(event.target.value); setRoomId(next?.rooms[0]?.id ?? ''); }}>{snapshot.properties.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label><label><span>Room</span><select value={roomId} onChange={(event) => setRoomId(event.target.value)}>{property?.rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label><footer><Dialog.Close>Cancel</Dialog.Close><button type="button" disabled={!unit || mutation.isPending} onClick={() => unit && mutation.mutate({ unitId: unit.id, propertyId, roomId })}>Reserve unit</button></footer></Dialog.Content></Dialog.Portal></Dialog.Root>;
}

function DetailsPanel({ record, snapshot, close, reserve, release, attention }: { readonly record: DeviceInventoryRecord | null; readonly snapshot: DeviceInventoryDashboardSnapshot; readonly close: () => void; readonly reserve: (unit: InventoryPhysicalUnit) => void; readonly release: (unit: InventoryPhysicalUnit) => void; readonly attention: (unit: InventoryPhysicalUnit) => void }) {
  if (!record) return null; const model = record.model;
  return <Drawer open onOpenChange={(open) => { if (!open) close(); }} title={model.displayName} description={`${model.manufacturer} · ${model.modelCode}`}><div className="inventory-details"><div className="inventory-details-hero"><ProductCrop position={model.imagePosition} /><span><b>{categoryLabels[model.category]}</b><strong>{model.controlMode.replace('_', ' ')}</strong><small>{model.securitySensitivity} sensitivity</small></span></div><dl><div><dt>Connectivity</dt><dd>{model.connectivity.join(' · ')}</dd></div><div><dt>Power</dt><dd>{model.powerType}</dd></div><div><dt>Suitable rooms</dt><dd>{model.suitableRoomTypes.join(', ')}</dd></div><div><dt>Firmware compatibility</dt><dd>{model.firmwareCompatibility}</dd></div></dl><section><h3>Capabilities</h3><div className="inventory-tags">{model.capabilities.map((capability) => <span key={capability}>{capability}</span>)}</div></section><section><h3>Explicit command codes</h3><div className="inventory-command-list">{model.commandCodes.map((code) => <code key={code}>{code}</code>)}</div></section><section><h3>Serialized physical units ({record.units.length})</h3><div className="inventory-unit-list">{record.units.map((unit) => { const property = snapshot.properties.find((candidate) => candidate.id === unit.propertyId); const room = property?.rooms.find((candidate) => candidate.id === unit.roomId); return <article key={unit.id}><header><span><strong>{unit.serialNumber}</strong><small>{unit.condition} · {unit.warehouseLocation}</small></span><b className={`inventory-status inventory-status--${unit.status.toLowerCase()}`}>{statusLabels[unit.status]}</b></header><p>{unit.deviceInstanceId ? `Instance ${unit.deviceInstanceId}` : 'No deployed instance'}{property ? ` · ${property.name} / ${room?.name}` : ''}</p><footer>{unit.status === 'AVAILABLE' && <><button type="button" onClick={() => reserve(unit)}>Reserve</button><button type="button" onClick={() => attention(unit)}>Mark attention</button></>}{unit.status === 'RESERVED' && <button type="button" onClick={() => release(unit)}>Release reservation</button>}{unit.status === 'ALLOCATED' && <span>Installed unit — use Maintenance workflow</span>}</footer></article>; })}</div></section></div></Drawer>;
}

function InventoryRail({ snapshot, open, setOpen }: { readonly snapshot: DeviceInventoryDashboardSnapshot; readonly open: boolean; readonly setOpen: (open: boolean) => void }) {
  return <aside id="inventory-context" className={`inventory-context ${open ? 'inventory-context--open' : ''}`} role={open ? 'dialog' : 'complementary'} aria-modal={open || undefined} aria-label="Inventory context">
    <button type="button" className="inventory-context-close" aria-label="Close inventory context" onClick={() => setOpen(false)}><X size={17} /></button>
    <section><header><h2>Available Device Catalog</h2><span>{snapshot.allModelCount} models</span></header><ul>{snapshot.categoryTotals.map((item) => <li key={item.category}><span className="inventory-category-icon"><Boxes size={14} /></span><span><strong>{categoryLabels[item.category]}</strong><small>{item.models} model{item.models === 1 ? '' : 's'} · {item.units} units</small></span><b>{item.available}</b></li>)}</ul></section>
    <section className="inventory-readiness"><h2>Allocation Readiness</h2><div><CircleGauge size={47} /><span><strong>{snapshot.allocationReadiness.percentage}%</strong><small>Client Allocation Readiness</small><b>{snapshot.allocationReadiness.percentage >= 75 ? 'Excellent' : 'Review stock'}</b></span></div><ul><li><CheckCircle2 /> Firmware validated <b>{snapshot.allocationReadiness.firmwareValidated}</b></li><li><CheckCircle2 /> Stock available <b>{snapshot.allocationReadiness.stockAvailable}</b></li><li><CheckCircle2 /> Pair-ready devices <b>{snapshot.allocationReadiness.pairReady}</b></li><li><CheckCircle2 /> Client-ready devices <b>{snapshot.allocationReadiness.clientReady}</b></li></ul></section>
    <section><header><h2>Low Stock / Attention</h2><span>{snapshot.lowStock.length} flagged</span></header><ul className="inventory-low-stock">{snapshot.lowStock.map((item) => <li key={item.modelId}><ProductCrop position={item.imagePosition} /><span><strong>{item.displayName}</strong><small>{item.modelCode}</small><em>{item.remaining} unit{item.remaining === 1 ? '' : 's'} left</em></span></li>)}</ul></section>
  </aside>;
}

function DeviceRowActions({ row, onDetails, onDecommission }: { readonly row: DeviceInventoryRecord; readonly onDetails: () => void; readonly onDecommission: () => void }) {
  return (
    <ActionsDropdown
      ariaLabel={`View ${row.model.displayName} details`}
      items={[
        {
          label: 'View details',
          icon: Eye,
          onClick: onDetails,
        },
        {
          label: 'Edit device',
          icon: Edit,
          onClick: onDetails,
        },
        {
          label: 'Configure',
          icon: Settings,
          onClick: onDetails,
        },
        {
          label: 'Decommission',
          icon: Trash2,
          danger: true,
          onClick: onDecommission,
        },
      ]}
    />
  );
}

function InventoryContent({ snapshot, filters, setFilters }: { readonly snapshot: DeviceInventoryDashboardSnapshot; readonly filters: DeviceInventoryDashboardFilters; readonly setFilters: (filters: DeviceInventoryDashboardFilters) => void }) {
  const { services } = useApplicationPlatform(); const queryClient = useQueryClient(); const [pairOpen, setPairOpen] = useState(false); const [filterOpen, setFilterOpen] = useState(false); const [contextOpen, setContextOpen] = useState(false); const [detailsModelId, setDetailsModelId] = useState<string | null>(null); const [allocationUnit, setAllocationUnit] = useState<InventoryPhysicalUnit | null>(null); const [releaseUnit, setReleaseUnit] = useState<InventoryPhysicalUnit | null>(null); const [attentionUnit, setAttentionUnit] = useState<InventoryPhysicalUnit | null>(null); const [decommissionUnit, setDecommissionUnit] = useState<InventoryPhysicalUnit | null>(null); const [toast, setToast] = useState('');
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const announce = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 5000); };
  const refresh = async () => queryClient.invalidateQueries({ queryKey: ['device-inventory-dashboard'] });
  const releaseMutation = useMutation({ mutationFn: (unit: InventoryPhysicalUnit) => services.deviceInventoryDashboard.releaseUnit(unit.id), onSuccess: async (_result, unit) => { await refresh(); announce(`Reservation ${unit.serialNumber} released. Owner permissions remain ${snapshot.ownerPermissionRevision}.`); setReleaseUnit(null); }, onError: (error: Error) => announce(error.message) });
  const attentionMutation = useMutation({ mutationFn: (unit: InventoryPhysicalUnit) => services.deviceInventoryDashboard.markAttention(unit.id), onSuccess: async (_result, unit) => { await refresh(); announce(`${unit.serialNumber} moved to Attention without changing any owner permission.`); setAttentionUnit(null); }, onError: (error: Error) => announce(error.message) });
  const decommissionMutation = useMutation({ mutationFn: async (unit: InventoryPhysicalUnit) => { if (unit.propertyId && unit.deviceInstanceId) { await services.roomConfigurator.unassignDevice(unit.roomId || '1', unit.deviceInstanceId); } await refresh(); }, onSuccess: (_result, unit) => { announce(`Unit ${unit.serialNumber} safely decommissioned from property.`); setDecommissionUnit(null); }, onError: (error: Error) => announce(error.message) });
  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const changeFilterOpen = (value: boolean) => { setFilterOpen(value); if (!value) window.setTimeout(() => filterToggleRef.current?.focus(), 0); };
  const closeContext = () => { setContextOpen(false); window.setTimeout(() => document.querySelector<HTMLButtonElement>('.inventory-context-trigger')?.focus(), 0); };
  useEffect(() => {
    if (!contextOpen) return undefined;
    const panel = document.getElementById('inventory-context'); panel?.querySelector<HTMLButtonElement>('.inventory-context-close')?.focus();
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeContext(); return; }
      if (event.key !== 'Tab' || !panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')); const first = focusable[0]; const last = focusable.at(-1);
      if (!first || !last) return; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKey, true); return () => document.removeEventListener('keydown', handleKey, true);
  }, [contextOpen]);
  const columns = useMemo<LegacyColumnDef<DeviceInventoryRecord>[]>(() => [
    { id: 'device', header: 'Device', cell: ({ row }) => <button type="button" className="inventory-device-cell" onClick={() => setDetailsModelId(row.original.model.id)}><ProductCrop position={row.original.model.imagePosition} /><strong>{row.original.model.displayName}</strong></button> },
    { id: 'category', header: 'Category', cell: ({ row }) => categoryLabels[row.original.model.category] },
    { id: 'model', header: 'Model', cell: ({ row }) => row.original.model.modelCode },
    { id: 'room', header: 'Suitable Room', cell: ({ row }) => row.original.model.suitableRoomTypes[0] },
    { id: 'stock', header: 'Stock / Units', cell: ({ row }) => `${row.original.units.length} units` },
    { id: 'status', header: 'Status', cell: ({ row }) => { const status = row.original.counts.ATTENTION || row.original.counts.RMA ? 'ATTENTION' : row.original.counts.AVAILABLE ? 'AVAILABLE' : row.original.counts.ALLOCATED ? 'ALLOCATED' : 'RESERVED'; return <span className={`inventory-status inventory-status--${status.toLowerCase()}`}>{statusLabels[status]}</span>; } },
    { id: 'power', header: 'Battery / Power', cell: ({ row }) => row.original.units.find((unit) => unit.batteryPercent !== undefined)?.batteryPercent ? `${row.original.units.find((unit) => unit.batteryPercent !== undefined)?.batteryPercent}%` : row.original.model.powerType },
    { id: 'connectivity', header: 'Connectivity', cell: ({ row }) => <span className="inventory-connect"><Wifi size={11} />{row.original.model.connectivity[0]}</span> },
    { id: 'allocation', header: 'Client Allocation', cell: ({ row }) => { const allocated = row.original.units.find((unit) => unit.propertyId); const property = snapshot.properties.find((candidate) => candidate.id === allocated?.propertyId); return property ? property.name : <span className="inventory-available">Available</span>; } },
    { id: 'actions', header: 'Actions', cell: ({ row }) => <DeviceRowActions row={row.original} onDetails={() => setDetailsModelId(row.original.model.id)} onDecommission={() => { if (row.original.units[0]) setDecommissionUnit(row.original.units[0]); else announce('No physical unit available to decommission.'); }} /> },
  ], [snapshot.properties]);
  const table = useLegacyTable({ data: snapshot.records, columns, getCoreRowModel: getCoreRowModel() });
  const details = detailsModelId ? snapshot.records.find((record) => record.model.id === detailsModelId) ?? null : null;
  const chartOption = useMemo(() => ({ animation: false, grid: { left: 34, right: 10, top: 18, bottom: 28 }, xAxis: { type: 'category', data: snapshot.categoryTotals.map((item) => categoryLabels[item.category]), axisLine: { lineStyle: { color: '#e6e8ec' } }, axisLabel: { fontSize: 9 } }, yAxis: { type: 'value', splitLine: { lineStyle: { color: '#f0f1f3' } }, axisLabel: { fontSize: 9 } }, series: [{ type: 'bar', barWidth: 28, itemStyle: { color: '#f58a3b', borderRadius: [3, 3, 0, 0] }, data: snapshot.categoryTotals.map((item) => item.units) }] }), [snapshot.categoryTotals]);
  return <AdminShell title="Device Inventory" subtitle="Manage serialized hardware assets, lifecycle status, and Controller Node deployment." searchPlaceholder="Search hardware assets, models, serials, or properties…" activeItem="Devices" contextRail={<InventoryRail snapshot={snapshot} open={contextOpen} setOpen={setContextOpen} />}><div className="device-inventory-page">
    <section className="inventory-kpis" aria-label="Inventory metrics"><article><div><h2>Total Available Devices</h2><strong>{snapshot.metrics.available}</strong><p><ArrowUpRight /> Physical warehouse units</p></div><ProductCrop position={0} /></article><article><div><h2>Online / Ready</h2><strong>{snapshot.metrics.ready}</strong><p><ArrowUpRight /> Pair-ready through backend</p></div><ProductCrop position={1} /></article><article><div><h2>Allocated to Clients</h2><strong>{snapshot.metrics.allocated}</strong><p><ArrowUpRight /> Installed physical units</p></div><ProductCrop position={13} /></article><article><div><h2>Low Battery / Attention</h2><strong>{snapshot.metrics.attention}</strong><p><AlertTriangle /> Needs operations review</p></div><ProductCrop position={14} /></article></section>
    <section className="inventory-table-card"><div className="inventory-toolbar"><Filters snapshot={snapshot} filters={filters} setFilters={setFilters} /><label className="inventory-search"><Search size={13} /><span className="sr-only">Search hardware inventory</span><input value={filters.search ?? ''} onChange={(event) => setFilters({ ...filters, search: event.target.value || undefined })} placeholder="Search hardware assets, models, serials, or properties…" /></label><button type="button" className="inventory-pair" onClick={() => setPairOpen(true)}><Plus size={15} /> Add Hardware Asset</button></div><div className="inventory-result-summary"><span>{snapshot.visibleUnitCount} serialized asset{snapshot.visibleUnitCount === 1 ? '' : 's'} across {snapshot.records.length} model{snapshot.records.length === 1 ? '' : 's'}</span>{activeFilterCount > 0 && <button type="button" onClick={() => setFilters({})}><X size={11} /> Clear {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}</button>}</div><div className="inventory-table-scroll" role="region" aria-label="Device inventory table" tabIndex={0}><table><thead>{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id}>{header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getVisibleCells().map((cell) => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table>{snapshot.records.length === 0 && (snapshot.metrics.totalUnits === 0 ? <div className="inventory-empty"><Boxes /><h2>Inventory is empty</h2><p>Register supported warehouse hardware to begin tracking serialized stock.</p><button type="button" onClick={() => setPairOpen(true)}>Add first hardware asset</button></div> : <div className="inventory-empty"><ListFilter /><h2>No inventory matches these filters</h2><p>Clear filters or search for another device, model, serial, or client.</p><button type="button" onClick={() => setFilters({})}>Clear all filters</button></div>)}</div></section>
    <section className="inventory-lower"><article><header><h2>Devices by Category</h2><span>This Month</span></header><EChartsPanel className="inventory-chart" ariaLabel={`Devices by Category this month: ${snapshot.categoryTotals.map((item) => `${categoryLabels[item.category]} ${item.units}`).join(', ')}`} option={chartOption} /></article><article role="region" aria-label={`Device Status Distribution this month: ${snapshot.statusTotals.map((item) => `${statusLabels[item.status]} ${item.count}`).join(', ')}`}><header><h2>Device Status Distribution</h2><span>This Month</span></header><div className="inventory-status-grid">{snapshot.statusTotals.map((item, index) => <div key={item.status}><i className={`inventory-status-dot inventory-status-dot--${index}`} /><small>{statusLabels[item.status]}</small><strong>{item.count}</strong><p>{Math.round(item.count / Math.max(1, snapshot.metrics.totalUnits) * 100)}%</p><span className={`inventory-spark inventory-spark--${index}`} /></div>)}</div></article></section>
    <button className="inventory-context-trigger" type="button" aria-expanded={contextOpen} aria-controls="inventory-context" onClick={() => setContextOpen(true)}><SlidersHorizontal size={15} /> Context <b>{snapshot.lowStock.length}</b></button>{contextOpen && <button type="button" className="inventory-context-scrim" aria-label="Close inventory context" onClick={() => setContextOpen(false)} />}<div className={`dashboard-toast ${toast ? 'dashboard-toast--visible' : ''}`} role="status" aria-live="polite">{toast}</div><PairDialog open={pairOpen} onOpenChange={setPairOpen} models={snapshot.catalog} announce={announce} /><AllocationDialog unit={allocationUnit} snapshot={snapshot} onOpenChange={(open) => { if (!open) setAllocationUnit(null); }} announce={announce} /><DetailsPanel record={details} snapshot={snapshot} close={() => setDetailsModelId(null)} reserve={(unit) => setAllocationUnit(unit)} release={setReleaseUnit} attention={setAttentionUnit} /><ConfirmDialog open={Boolean(releaseUnit)} onOpenChange={(open) => { if (!open) setReleaseUnit(null); }} title="Release reservation?" description={`Return ${releaseUnit?.serialNumber ?? 'this unit'} to available warehouse stock. Installed devices cannot be released here and owner permissions will not change.`} onConfirm={() => releaseUnit && releaseMutation.mutate(releaseUnit)} /><ConfirmDialog open={Boolean(attentionUnit)} onOpenChange={(open) => { if (!open) setAttentionUnit(null); }} title="Mark device for attention?" description={`${attentionUnit?.serialNumber ?? 'This unit'} will be removed from allocation-ready stock for operations review.`} onConfirm={() => attentionUnit && attentionMutation.mutate(attentionUnit)} /><ConfirmDialog open={Boolean(decommissionUnit)} onOpenChange={(open) => { if (!open) setDecommissionUnit(null); }} title="Decommission device unit?" description={`Decommission ${decommissionUnit?.serialNumber ?? 'this unit'} safely. This removes its property allocation.`} onConfirm={() => decommissionUnit && decommissionMutation.mutate(decommissionUnit)} />
    <Dialog.Root open={filterOpen} onOpenChange={changeFilterOpen}><Dialog.Portal><Dialog.Overlay className="inventory-overlay" /><Dialog.Content className="inventory-filter-dialog"><header><Dialog.Title>Inventory filters</Dialog.Title><Dialog.Close aria-label="Close inventory filters"><X size={17} /></Dialog.Close></header><Filters snapshot={snapshot} filters={filters} setFilters={setFilters} close={() => changeFilterOpen(false)} /></Dialog.Content></Dialog.Portal></Dialog.Root>
  </div></AdminShell>;
}

function MockDeviceInventoryPage() {
  const [filters, setFilters] = useState<DeviceInventoryDashboardFilters>({}); const query = useDeviceInventoryDashboardQuery(filters);
  if (query.isPending) return <StateView />; if (query.isError) return <StateView error={query.error} retry={() => void query.refetch()} />;
  return <InventoryContent snapshot={query.data} filters={filters} setFilters={setFilters} />;
}

export function DeviceInventoryPage() {
  const platform = useApplicationPlatform();
  return platform.environment.useMockApi ? <MockDeviceInventoryPage /> : <HardwareInventoryPage />;
}
