import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Activity, AirVent, Bell, Building2, ChevronDown, ChevronLeft, Clock3, CloudSun,
  HardDrive, House, LayoutList, Lightbulb, LockKeyhole, Menu,
  PanelLeftOpen, PanelRightOpen, Plus, RefreshCw, Save, Search, Settings, ShieldCheck,
  SlidersHorizontal, Siren, Thermometer, Trash2, Users, X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useForm } from 'react-hook-form';
import { NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import villaStrip from '../assets/images/dashboard-villas-strip.png';
import roomGrid from '../assets/images/room-directory-luxury-grid.png';
import { CasahostWordmark } from '../components/casahost-wordmark';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { queryKeys } from '../app/query-keys';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import { useRoomConfiguratorQuery } from '../hooks/use-platform-queries';
import { RepositoryError, type RoomConfiguration, type RoomConfiguratorSnapshot, type RoomDeviceRecord, type RoomDirectoryItem } from '../repositories/interfaces';
import type { HouseId, RoomId } from '../types/domain/shared';
import './dashboard-page.css';
import './room-configurator-page.css';

const navigation: readonly { readonly label: string; readonly icon: LucideIcon; readonly to: string }[] = [
  { label: 'Overview', icon: House, to: '/admin/dashboard' },
  { label: 'Villas', icon: Building2, to: '/admin/housings' },
  { label: 'Clients', icon: Users, to: '/admin/users' },
  { label: 'Devices', icon: HardDrive, to: '/admin/devices' },
];

const tabs = ['Configuration', 'Devices', 'Automations', 'Activity Log'] as const;
type RoomTab = (typeof tabs)[number];

const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const configurationSchema = z.object({
  targetTemperature: z.number().min(16, 'Use a target from 16 to 30 °C.').max(30, 'Use a target from 16 to 30 °C.'),
  targetHumidity: z.number().min(30, 'Use humidity from 30 to 70%.').max(70, 'Use humidity from 30 to 70%.'),
  fanSpeed: z.enum(['Auto', 'Low', 'Medium', 'High']), climateMode: z.enum(['Cool', 'Heat', 'Auto', 'Off']),
  defaultLightingScene: z.enum(['Relax', 'Bright', 'Reading', 'Night']), dimLevel: z.number().min(0).max(100),
  accentLights: z.boolean(), nightLights: z.boolean(), accessLevel: z.enum(['Private', 'Shared', 'Staff only']),
  doorLockPolicy: z.enum(['Auto Lock', 'Manual', 'Scheduled']), occupancyVisibility: z.enum(['Restricted', 'Owner & Staff', 'Staff only']), guestAccess: z.boolean(),
  morningTime: z.string().regex(timePattern, 'Use 24-hour time, for example 07:00.'), dayTime: z.string().regex(timePattern, 'Use 24-hour time.'),
  eveningTime: z.string().regex(timePattern, 'Use 24-hour time.'), nightTime: z.string().regex(timePattern, 'Use 24-hour time.'),
  notes: z.string().max(300, 'Room notes are limited to 300 characters.'),
});

function RoomCrop({ position, className = '' }: { readonly position: number; readonly className?: string }) {
  const column = position % 4; const row = Math.floor(position / 4);
  return <span aria-hidden="true" className={`room-image-crop ${className}`} style={{ backgroundImage: `url(${roomGrid})`, backgroundPosition: `${column * 33.333}% ${row * 100}%` }} />;
}

function VillaCrop() { return <span aria-hidden="true" className="room-villa-crop" style={{ backgroundImage: `url(${villaStrip})`, backgroundPosition: '100% center' }} />; }
function AdminCrop() { return <span aria-hidden="true" className="room-admin-crop" style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: '100% center' }} />; }

const canonicalRoomTypes = ['LIVING_ROOM', 'BEDROOM', 'KITCHEN', 'BATHROOM', 'ENTRANCE', 'OTHER'] as const;
type CanonicalRoomType = (typeof canonicalRoomTypes)[number];

function AddRoomModal({
  open,
  onClose,
  rooms,
  onCreate,
  onUpdate,
  onDelete,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly rooms: readonly RoomDirectoryItem[];
  readonly onCreate: (name: string, type: CanonicalRoomType) => Promise<void>;
  readonly onUpdate: (roomId: string, name: string, type: CanonicalRoomType) => Promise<void>;
  readonly onDelete: (roomId: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState<CanonicalRoomType>('BEDROOM');
  const [selectedId, setSelectedId] = useState(rooms[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  if (!open) return null;

  const handleCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate(name.trim(), type);
      setName('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async () => {
    if (!selectedId || !name.trim()) return;
    setBusy(true);
    try {
      await onUpdate(selectedId, name.trim(), type);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="room-modal-scrim" role="dialog" aria-modal="true" aria-label="Room management">
      <div className="room-modal-card">
        <header>
          <h2>Manage &amp; Add Rooms</h2>
          <button type="button" aria-label="Close dialog" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="room-modal-body">
          <label>
            Room Name
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Master Suite" />
          </label>
          <label>
            Room Type
            <select value={type} onChange={(event) => setType(event.target.value as CanonicalRoomType)}>
              {canonicalRoomTypes.map((item) => <option key={item} value={item}>{item.replace('_', ' ')}</option>)}
            </select>
          </label>
        </div>
        <div className="room-modal-actions">
          <button type="button" className="primary" disabled={busy || !name.trim()} onClick={() => void handleCreate()}>
            <Plus size={13} /> Add Room
          </button>
          {rooms.length > 0 && (
            <>
              <select
                aria-label="Room to edit or delete"
                value={selectedId}
                onChange={(event) => {
                  const id = event.target.value;
                  setSelectedId(id);
                  const room = rooms.find((r) => r.id === id);
                  if (room) {
                    setName(room.name);
                    if (canonicalRoomTypes.includes(room.type as CanonicalRoomType)) {
                      setType(room.type as CanonicalRoomType);
                    }
                  }
                }}
              >
                {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
              </select>
              <button type="button" disabled={busy || !selectedId || !name.trim()} onClick={() => void handleUpdate()}>
                <Save size={13} /> Update Selected
              </button>
              <button type="button" className="danger" disabled={busy || !selectedId} onClick={() => setDeleteTarget(selectedId)}>
                <Trash2 size={13} /> Delete Selected
              </button>
            </>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(op) => { if (!op) setDeleteTarget(null); }}
        title="Delete room?"
        description="This permanently removes the room when no devices or controllers reference it."
        onConfirm={() => {
          const id = deleteTarget;
          setDeleteTarget(null);
          if (id) {
            setBusy(true);
            void onDelete(id).finally(() => { setBusy(false); onClose(); });
          }
        }}
      />
    </div>
  );
}

function RoomState({ error, retry, propertyId, isMock = false }: { readonly error?: unknown; readonly retry?: () => void; readonly propertyId?: string; readonly isMock?: boolean }) {
  const navigate = useNavigate();
  if (!error) return <div className="dashboard-state" aria-label="Loading room configurator"><RefreshCw className="dashboard-state__spinner" size={24} /><h1>Preparing room configurator</h1><p>Loading room defaults, physical allocations and effective owner policy…</p><div className="dashboard-skeleton-grid" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <span key={index} />)}</div></div>;
  const message = error instanceof Error ? error.message : 'Unable to load the room configurator.';
  const notFound = error instanceof RepositoryError ? error.code === 'NOT_FOUND' : message.toLowerCase().includes('not found');
  const empty = message.toLowerCase().includes('no rooms configured');
  return <div className="dashboard-state dashboard-state--error" role="alert"><Siren size={28} /><h1>{empty ? 'No rooms configured yet' : notFound ? 'Room not found' : 'Room configurator unavailable'}</h1><p>{message}</p>{empty && propertyId ? <EmptyRoomCreationForm propertyId={propertyId} /> : <div className="room-state-actions">{propertyId && <button type="button" onClick={() => void navigate(`/admin/housings/${propertyId}/rooms?addRoom=1`)}>Add Room</button>}{notFound && isMock && <button type="button" onClick={() => void navigate('/admin/rooms/room-master-suite')}>Open Master Suite</button>}{!empty && !notFound && <button type="button" onClick={retry}>Retry room</button>}</div>}</div>;
}

function EmptyRoomCreationForm({ propertyId }: { readonly propertyId: string }) {
  const { services } = useApplicationPlatform();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [type, setType] = useState<CanonicalRoomType>('OTHER');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) { setError('Enter a room name.'); return; }
    setBusy(true); setError('');
    try {
      await services.rooms.create({ houseId: propertyId as HouseId, name: name.trim(), type: type as never, status: 'ACTIVE' });
      void navigate(`/admin/housings/${propertyId}/rooms`);
    } catch (err: unknown) { setError(err instanceof Error ? err.message : 'Unable to create room.'); } finally { setBusy(false); }
  };
  return <div className="room-empty-create"><label>Room name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Primary Bedroom" /></label><label>Room type<select value={type} onChange={(event) => setType(event.target.value as CanonicalRoomType)}>{canonicalRoomTypes.map((item) => <option key={item} value={item}>{item.replace('_', ' ')}</option>)}</select></label><button type="button" disabled={busy} onClick={() => void submit()}><Plus size={13} /> {busy ? 'Adding…' : 'Add Room'}</button>{error && <span role="alert">{error}</span>}</div>;
}

function FieldShell({ label, hint, error, children }: { readonly label: string; readonly hint?: string | undefined; readonly error?: string | undefined; readonly children: React.ReactNode }) {
  return <label className="room-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}{error && <em role="alert">{error}</em>}</label>;
}

function ToggleField({ label, checked, onChange }: { readonly label: string; readonly checked: boolean; readonly onChange: (value: boolean) => void }) {
  return <label className="room-toggle"><span>{label}</span><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><i aria-hidden="true" /><small>{checked ? 'On' : 'Off'}</small></label>;
}

function ConfigurationTab({ form }: { readonly form: ReturnType<typeof useForm<RoomConfiguration>> }) {
  const { register, watch, setValue, formState: { errors } } = form;
  const values = watch();
  const focus = (name: keyof RoomConfiguration) => document.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  return <div className="room-config-cards">
    <section className="room-config-card" aria-labelledby="climate-defaults"><header><span><Thermometer size={16} /></span><div><h2 id="climate-defaults">Climate Defaults</h2><p>Set default temperature, humidity and ventilation.</p></div><button type="button" onClick={() => focus('targetTemperature')}>Edit</button></header><div className="room-field-grid room-field-grid--four"><FieldShell label="Temperature" error={errors.targetTemperature?.message}><div className="room-number"><input aria-label="Temperature" type="number" step="0.5" {...register('targetTemperature', { valueAsNumber: true })} /><b>°C</b></div></FieldShell><FieldShell label="Humidity" error={errors.targetHumidity?.message}><div className="room-number"><input aria-label="Humidity" type="number" {...register('targetHumidity', { valueAsNumber: true })} /><b>%</b></div></FieldShell><FieldShell label="Fan Speed"><select aria-label="Fan Speed" {...register('fanSpeed')}><option>Auto</option><option>Low</option><option>Medium</option><option>High</option></select></FieldShell><FieldShell label="Mode"><select aria-label="Climate Mode" {...register('climateMode')}><option>Cool</option><option>Heat</option><option>Auto</option><option>Off</option></select></FieldShell></div></section>
    <section className="room-config-card" aria-labelledby="lighting-scenes"><header><span><Lightbulb size={16} /></span><div><h2 id="lighting-scenes">Lighting Scenes</h2><p>Define default lighting scene and ambiance.</p></div><button type="button" onClick={() => focus('defaultLightingScene')}>Edit</button></header><div className="room-field-grid room-field-grid--four"><FieldShell label="Default Scene"><select aria-label="Default Scene" {...register('defaultLightingScene')}><option>Relax</option><option>Bright</option><option>Reading</option><option>Night</option></select></FieldShell><FieldShell label="Dim Level"><div className="room-number"><input aria-label="Dim Level" type="number" {...register('dimLevel', { valueAsNumber: true })} /><b>%</b></div></FieldShell><ToggleField label="Accent Lights" checked={values.accentLights} onChange={(value) => setValue('accentLights', value, { shouldDirty: true })} /><ToggleField label="Night Lights" checked={values.nightLights} onChange={(value) => setValue('nightLights', value, { shouldDirty: true })} /></div></section>
    <section className="room-config-card" aria-labelledby="privacy-access"><header><span><LockKeyhole size={16} /></span><div><h2 id="privacy-access">Privacy &amp; Access</h2><p>Control room access level and privacy settings.</p></div><button type="button" onClick={() => focus('accessLevel')}>Edit</button></header><div className="room-field-grid room-field-grid--four"><FieldShell label="Access Level"><select aria-label="Access Level" {...register('accessLevel')}><option>Private</option><option>Shared</option><option>Staff only</option></select></FieldShell><FieldShell label="Door Lock"><select aria-label="Door Lock" {...register('doorLockPolicy')}><option>Auto Lock</option><option>Manual</option><option>Scheduled</option></select></FieldShell><FieldShell label="Occupancy Visibility"><select aria-label="Occupancy Visibility" {...register('occupancyVisibility')}><option>Restricted</option><option>Owner &amp; Staff</option><option>Staff only</option></select></FieldShell><ToggleField label="Guest Access" checked={values.guestAccess} onChange={(value) => setValue('guestAccess', value, { shouldDirty: true })} /></div></section>
    <section className="room-config-card" aria-labelledby="scheduling"><header><span><Clock3 size={16} /></span><div><h2 id="scheduling">Scheduling</h2><p>Set routines for climate, lighting and blinds.</p></div><button type="button" onClick={() => focus('morningTime')}>Edit</button></header><div className="room-field-grid room-field-grid--four"><FieldShell label="Morning" hint="Wake up" error={errors.morningTime?.message}><input aria-label="Morning Time" type="time" {...register('morningTime')} /></FieldShell><FieldShell label="Day" hint="Daylight" error={errors.dayTime?.message}><input aria-label="Day Time" type="time" {...register('dayTime')} /></FieldShell><FieldShell label="Evening" hint="Relax" error={errors.eveningTime?.message}><input aria-label="Evening Time" type="time" {...register('eveningTime')} /></FieldShell><FieldShell label="Night" hint="Sleep" error={errors.nightTime?.message}><input aria-label="Night Time" type="time" {...register('nightTime')} /></FieldShell></div></section>
    <section className="room-config-card room-notes" aria-labelledby="room-notes"><header><span><LayoutList size={16} /></span><div><h2 id="room-notes">Room Notes</h2><p>Add important notes or special instructions.</p></div><button type="button" onClick={() => focus('notes')}>Edit</button></header><textarea aria-label="Room Notes" rows={2} {...register('notes')} /><div><small>Updated by Admin · repository persisted</small><span>{values.notes.length} / 300</span></div>{errors.notes?.message && <em role="alert">{errors.notes.message}</em>}</section>
  </div>;
}

export function ConfigurationUnavailable() {
  return <div className="room-empty" role="status"><Settings size={22} /><strong>Room configuration is not available</strong><span>The connected backend exposes room and device inventory, but no room-configuration persistence endpoint yet.</span></div>;
}

const categoryIcons: Record<string, LucideIcon> = { Climate: Thermometer, Lighting: Lightbulb, 'Security & Sensors': ShieldCheck, Safety: Siren, Comfort: AirVent };

function PermissionPolicy({ device }: { readonly device: RoomDeviceRecord }) {
  return <div className={`device-permission device-permission--${device.ownerControl.toLowerCase()}`}><span>{device.ownerControl.replace('_', ' ')}</span>{device.ownerCommands.length ? <div>{device.ownerCommands.map((command) => <code key={command.code} title={command.code}>{command.code}</code>)}</div> : <small>No owner commands</small>}</div>;
}

function DevicesTab({ snapshot, announce }: { readonly snapshot: RoomConfiguratorSnapshot; readonly announce: (message: string) => void }) {
  const { services } = useApplicationPlatform(); const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState(''); const [category, setCategory] = useState('All'); const [status, setStatus] = useState('All');
  const [unassignTarget, setUnassignTarget] = useState<RoomDeviceRecord | null>(null);
  const queryId = `${snapshot.property.id}?roomId=${encodeURIComponent(snapshot.room.id)}`;
  const mutation = useMutation({
    mutationFn: (deviceRecordId: string) => services.roomConfigurator.allocateDevice({ roomId: queryId, deviceRecordId }),
    onSuccess: async (_data, deviceRecordId) => {
      const before = snapshot.devices.find((item) => item.id === deviceRecordId);
      const after = snapshot.devices.find((item) => item.id === deviceRecordId);
      await queryClient.invalidateQueries({ queryKey: ['room-configurator'] });
      announce(`Physical device allocated to ${snapshot.room.name}. Owner policy remains ${after?.ownerControl ?? before?.ownerControl} with unchanged commands.`);
    },
    onError: (error: Error) => announce(error.message),
  });
  const unassign = useMutation({
    mutationFn: (deviceRecordId: string) => services.roomConfigurator.unassignDevice(queryId, deviceRecordId),
    onSuccess: async (_data, deviceRecordId) => {
      const previous = snapshot.devices.find((item) => item.id === deviceRecordId);
      await queryClient.invalidateQueries({ queryKey: ['room-configurator'] });
      announce(`Physical assignment removed. Owner policy remains ${previous?.ownerControl ?? 'unchanged'}; permissions were not edited.`);
    },
    onError: (error: Error) => announce(error.message),
  });
  const rows = useMemo(() => snapshot.devices.filter((device) => { const text = `${device.deviceType} ${device.modelName} ${device.modelCode} ${device.serialNumber ?? ''}`.toLowerCase(); const statusMatch = status === 'All' || (status === 'Assigned' ? device.assignedRoomId === snapshot.room.id : status === 'Available' ? !device.assignedRoomId && device.inventoryAvailable > 0 : !device.assignedRoomId && device.inventoryAvailable === 0); return (!search || text.includes(search.toLowerCase())) && (category === 'All' || device.category === category) && statusMatch; }), [category, search, snapshot.devices, snapshot.room.id, status]);
  return <section className="devices-workspace" aria-labelledby="device-allocation-heading"><header className="device-toolbar"><div><h2 id="device-allocation-heading">Physical Device Allocation</h2><p>Assign warehouse inventory to this room. Owner control is evaluated independently.</p></div><label><Search size={13} /><span className="sr-only">Search devices</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search model or serial" /></label><select aria-label="Device Category" value={category} onChange={(event) => setCategory(event.target.value)}><option>All</option>{Object.keys(categoryIcons).map((value) => <option key={value}>{value}</option>)}</select><select aria-label="Allocation Status" value={status} onChange={(event) => setStatus(event.target.value)}><option>All</option><option>Assigned</option><option>Available</option><option>No stock</option></select></header>
    <div className="permission-explainer"><ShieldCheck size={17} /><div><strong>Physical assignment ≠ owner permission</strong><p>Assigning inventory creates a deployed room instance. It never grants commands; effective policy and explicit command codes stay unchanged.</p><button type="button" onClick={() => void navigate(`/admin/users/${snapshot.property.ownerAccessUserId}/device-permissions?houseId=${snapshot.property.ownerAccessHouseId}&roomId=${snapshot.ownerAccessRoomId}`)}>Manage owner access</button></div></div>
    <div className="device-list" role="list" aria-label="Device allocation candidates">{rows.map((device) => { const Icon = categoryIcons[device.category] ?? HardDrive; const assigned = device.assignedRoomId === snapshot.room.id; return <article key={device.id} role="listitem" className="device-row"><span className="device-row__icon"><Icon size={17} /></span><div className="device-row__identity"><span>{device.category}</span><strong>{device.deviceType}</strong><small>{device.modelName} · {device.modelCode}</small></div><div className="device-row__facts"><span><b>Capabilities</b>{device.capabilities.join(' · ')}</span><span><b>Inventory</b>{assigned ? `Allocated · ${device.inventoryCondition}` : device.inventoryAvailable > 0 ? `${device.inventoryAvailable} available · ${device.inventoryCondition}` : 'No stock available'}</span><span><b>Physical instance</b>{assigned ? `${device.serialNumber} · ${device.runtimeStatus}` : 'Not paired · UNPAIRED'}</span></div><div className="device-row__policy"><b>Effective owner control</b><PermissionPolicy device={device} /></div><div className="device-row__action">{assigned ? <button type="button" onClick={() => setUnassignTarget(device)}><Trash2 size={12} /> Unassign</button> : <button type="button" disabled={device.inventoryAvailable < 1 || mutation.isPending} onClick={() => device.inventoryAvailable < 1 ? announce('No warehouse stock is available for this model.') : mutation.mutate(device.id)}><Plus size={12} />{device.inventoryAvailable > 0 ? 'Allocate' : 'No stock'}</button>}{device.ownerAccessDeviceInstanceId && <button type="button" aria-label={`Manage owner access for ${device.deviceType}`} onClick={() => void navigate(`/admin/users/${snapshot.property.ownerAccessUserId}/device-permissions?houseId=${snapshot.property.ownerAccessHouseId}&roomId=${snapshot.ownerAccessRoomId}&deviceId=${device.ownerAccessDeviceInstanceId}`)}><ShieldCheck size={12} /> Owner access</button>}</div></article>; })}{rows.length === 0 && <div className="room-empty"><HardDrive size={22} /><strong>No devices match these filters</strong><span>Clear search or filters to view repository allocation records.</span></div>}</div>
    <ConfirmDialog open={Boolean(unassignTarget)} onOpenChange={(open) => { if (!open) setUnassignTarget(null); }} title="Unassign physical device?" description={`This removes ${unassignTarget?.modelName ?? 'this device'} from ${snapshot.room.name} and returns it to inventory. Owner permissions are separate and will not be changed.`} onConfirm={() => { if (unassignTarget) unassign.mutate(unassignTarget.id); setUnassignTarget(null); }} />
  </section>;
}

function AutomationsTab({ snapshot, announce }: { readonly snapshot: RoomConfiguratorSnapshot; readonly announce: (message: string) => void }) {
  const { services } = useApplicationPlatform(); const queryClient = useQueryClient();
  const mutation = useMutation({ mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => services.roomConfigurator.toggleAutomation(snapshot.room.id, id, enabled), onSuccess: (data) => { queryClient.setQueryData(queryKeys.roomConfigurator(snapshot.room.id), data); announce('Automation state saved through the room service boundary.'); }, onError: (error: Error) => announce(error.message) });
  return <section className="room-secondary-tab" aria-labelledby="automation-heading"><header><div><h2 id="automation-heading">Room Automations</h2><p>Repository-driven rules for {snapshot.room.name}.</p></div><span>{snapshot.automations.filter((item) => item.enabled).length} active</span></header><div className="automation-list">{snapshot.automations.map((automation) => <article key={automation.id}><div><SlidersHorizontal size={17} /><span><strong>{automation.name}</strong><small>IF {automation.trigger}</small><small>THEN {automation.action}</small></span></div><label><span className="sr-only">{automation.name}</span><input type="checkbox" checked={automation.enabled} disabled={mutation.isPending} onChange={(event) => mutation.mutate({ id: automation.id, enabled: event.target.checked })} /><i />{automation.enabled ? 'Enabled' : 'Disabled'}</label></article>)}</div></section>;
}

function ActivityTab({ snapshot }: { readonly snapshot: RoomConfiguratorSnapshot }) {
  const [search, setSearch] = useState(''); const rows = snapshot.activities.filter((item) => `${item.event} ${item.source} ${item.actor}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="room-secondary-tab" aria-labelledby="activity-heading"><header><div><h2 id="activity-heading">Room Activity Log</h2><p>Operational and permission-evaluation events returned by the repository.</p></div><label className="room-activity-search"><Search size={13} /><span className="sr-only">Search activity</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search activity" /></label></header><div className="room-table-scroll" role="region" aria-label="Room activity table" tabIndex={0}><table><thead><tr><th>Time</th><th>Event</th><th>Source</th><th>User / System</th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td>{item.time}</td><td>{item.event}</td><td>{item.source}</td><td>{item.actor}</td></tr>)}</tbody></table>{rows.length === 0 && <div className="room-empty"><Activity size={22} /><strong>No activity matches</strong><span>Try another event, source or actor.</span></div>}</div></section>;
}

function RoomDirectory({ snapshot, open, close, onSelect, panelRef, closeRef, onKeyDown, announce, onOpenAdd }: { readonly snapshot: RoomConfiguratorSnapshot; readonly open: boolean; readonly close: () => void; readonly onSelect: (room: RoomDirectoryItem) => void; readonly panelRef: React.RefObject<HTMLElement | null>; readonly closeRef: React.RefObject<HTMLButtonElement | null>; readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; readonly announce: (message: string) => void; readonly onOpenAdd: () => void }) {
  return <aside ref={panelRef} id="room-directory" className={`room-directory ${open ? 'room-directory--open' : ''}`} role={open ? 'dialog' : 'complementary'} aria-modal={open ? 'true' : undefined} aria-label="Room directory" onKeyDown={onKeyDown}><button ref={closeRef} className="room-drawer-close" type="button" aria-label="Close room directory" onClick={close}><X size={17} /></button><button type="button" className="room-property-select" onClick={() => announce(`${snapshot.property.name} is the selected property.`)}><VillaCrop /><strong>{snapshot.property.name}</strong><ChevronDown size={13} /></button>{snapshot.floors.map((floor) => <section key={floor.name}><h2>{floor.name}</h2><div>{floor.rooms.map((room) => <button type="button" key={room.id} className={room.id === snapshot.room.id ? 'selected' : ''} aria-current={room.id === snapshot.room.id ? 'page' : undefined} onClick={() => onSelect(room)}><RoomCrop position={room.imagePosition} /><span><strong>{room.name}</strong><small>{room.floor} · {room.deviceCount} devices</small></span><i className={`room-health room-health--${room.health.toLowerCase()}`} /></button>)}</div></section>)}<button type="button" className="room-add" onClick={onOpenAdd}><Plus size={14} /> Add Room</button></aside>;
}

function RoomSummaryRail({ snapshot, open, close, panelRef, closeRef, onKeyDown, dirty, submitting, onSave, onDiscard }: { readonly snapshot: RoomConfiguratorSnapshot; readonly open: boolean; readonly close: () => void; readonly panelRef: React.RefObject<HTMLElement | null>; readonly closeRef: React.RefObject<HTMLButtonElement | null>; readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; readonly dirty: boolean; readonly submitting: boolean; readonly onSave: () => void; readonly onDiscard: () => void }) {
  return <aside ref={panelRef} id="room-summary" className={`room-summary ${open ? 'room-summary--open' : ''}`} role={open ? 'dialog' : 'complementary'} aria-modal={open ? 'true' : undefined} aria-label="Room summary and save controls" onKeyDown={onKeyDown}><button ref={closeRef} className="room-drawer-close" type="button" aria-label="Close room summary" onClick={close}><X size={17} /></button><section><h2>Room Summary</h2><dl><div><dt>Room</dt><dd>{snapshot.room.name}</dd></div><div><dt>Floor</dt><dd>{snapshot.room.floor}</dd></div><div><dt>Zone Type</dt><dd>{snapshot.room.zone}</dd></div><div><dt>Area</dt><dd>{snapshot.room.areaSquareMetres} m²</dd></div><div><dt>Devices</dt><dd>{snapshot.room.deviceCount}</dd></div></dl></section><section><h2>Active Presets</h2>{snapshot.activePresets.length ? <ul>{snapshot.activePresets.map((preset, index) => <li key={preset.id}><span className={`preset-icon preset-icon--${index}`}><CloudSun size={14} /></span><span><strong>{preset.label}</strong><small>{preset.value}</small></span><i className={preset.active ? 'active' : ''} /></li>)}</ul> : <p className="room-empty">No active presets reported.</p>}</section><section className="room-save-card"><header><h2>Save Changes</h2>{dirty && <span>Unsaved</span>}</header><p>{dirty ? 'Review your changes and save the room configuration.' : 'Configuration is synchronized with the repository.'}</p><button type="button" className="primary" disabled={!dirty || submitting} onClick={onSave}><Save size={13} />{submitting ? 'Saving…' : 'Save All Changes'}</button><button type="button" disabled={!dirty || submitting} onClick={onDiscard}>Discard Changes</button></section></aside>;
}

function RoomConfiguratorContent({ snapshot, propertyId }: { readonly snapshot: RoomConfiguratorSnapshot; readonly propertyId: string }) {
  const navigate = useNavigate(); const { services } = useApplicationPlatform(); const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<RoomTab>('Configuration'); const [sidebarOpen, setSidebarOpen] = useState(false); const [directoryOpen, setDirectoryOpen] = useState(false); const [summaryOpen, setSummaryOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState(''); const [discardOpen, setDiscardOpen] = useState(false); const [pendingRoom, setPendingRoom] = useState<RoomDirectoryItem | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(() => searchParams.get('addRoom') === '1');
  const navToggleRef = useRef<HTMLButtonElement>(null); const navCloseRef = useRef<HTMLButtonElement>(null); const navPanelRef = useRef<HTMLElement>(null);
  const directoryToggleRef = useRef<HTMLButtonElement>(null); const directoryCloseRef = useRef<HTMLButtonElement>(null); const directoryPanelRef = useRef<HTMLElement>(null);
  const summaryToggleRef = useRef<HTMLButtonElement>(null); const summaryCloseRef = useRef<HTMLButtonElement>(null); const summaryPanelRef = useRef<HTMLElement>(null); const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const form = useForm<RoomConfiguration>({ resolver: zodResolver(configurationSchema), defaultValues: snapshot.configuration, mode: 'onBlur' });
  const dirty = form.formState.isDirty;

  const announce = useCallback((message: string) => { setStatusMessage(message); window.setTimeout(() => setStatusMessage(''), 5000); }, []);
  const invalidateRoomData = useCallback(async () => {
    await queryClient.resetQueries({ queryKey: ['room-configurator'] });
    await queryClient.invalidateQueries({ queryKey: ['room-configurator'] });
    await queryClient.invalidateQueries({ queryKey: ['rooms', propertyId] });
    await queryClient.invalidateQueries({ queryKey: ['housings', propertyId, 'details'] });
    await queryClient.invalidateQueries({ queryKey: ['housings', propertyId, 'onboarding'] });
  }, [propertyId, queryClient]);
  const createRoom = useCallback(async (name: string, type: string) => {
    await services.rooms.create({ houseId: propertyId as HouseId, name, type: type as never, status: 'ACTIVE' });
    await invalidateRoomData();
    announce(`${name} added to ${snapshot.property.name}.`);
  }, [announce, invalidateRoomData, propertyId, services.rooms, snapshot.property.name]);
  const updateRoom = useCallback(async (roomId: string, name: string, type: string) => {
    await services.rooms.update(roomId as RoomId, { houseId: propertyId as HouseId, name, type: type as never });
    await invalidateRoomData();
    announce(`${name} updated.`);
  }, [announce, invalidateRoomData, propertyId, services.rooms]);
  const deleteRoom = useCallback(async (roomId: string) => {
    try {
      await services.rooms.delete(roomId as RoomId, propertyId as HouseId);
      await invalidateRoomData();
      announce('Room deleted successfully.');
      const remainingRooms = snapshot.floors.flatMap((f) => f.rooms).filter((r) => r.id !== roomId);
      if (remainingRooms.length > 0 && remainingRooms[0]) {
        void navigate(`/admin/housings/${propertyId}/rooms?roomId=${encodeURIComponent(remainingRooms[0].id)}`);
      } else {
        void navigate(`/admin/housings/${propertyId}`);
      }
    } catch (err: unknown) {
      announce(err instanceof Error ? err.message : 'Unable to delete room.');
    }
  }, [announce, invalidateRoomData, navigate, propertyId, services.rooms, snapshot.floors]);
  useEffect(() => { const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); }; window.addEventListener('beforeunload', beforeUnload); return () => window.removeEventListener('beforeunload', beforeUnload); }, [dirty]);
  const closeNav = useCallback(() => { setSidebarOpen(false); window.setTimeout(() => navToggleRef.current?.focus(), 0); }, []); const closeDirectory = useCallback(() => { setDirectoryOpen(false); window.setTimeout(() => directoryToggleRef.current?.focus(), 0); }, []); const closeSummary = useCallback(() => { setSummaryOpen(false); window.setTimeout(() => summaryToggleRef.current?.focus(), 0); }, []);
  useEffect(() => { if (!sidebarOpen) return undefined; navCloseRef.current?.focus(); const handler = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') closeNav(); }; document.addEventListener('keydown', handler, true); return () => document.removeEventListener('keydown', handler, true); }, [closeNav, sidebarOpen]);
  useEffect(() => { if (!directoryOpen) return undefined; directoryCloseRef.current?.focus(); const handler = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') closeDirectory(); }; document.addEventListener('keydown', handler, true); return () => document.removeEventListener('keydown', handler, true); }, [closeDirectory, directoryOpen]);
  useEffect(() => { if (!summaryOpen) return undefined; summaryCloseRef.current?.focus(); const handler = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') closeSummary(); }; document.addEventListener('keydown', handler, true); return () => document.removeEventListener('keydown', handler, true); }, [closeSummary, summaryOpen]);
  const trap = (event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null) => { if (event.key !== 'Tab' || !panel) return; const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')); const first = focusable[0]; const last = focusable.at(-1); if (!first || !last) return; if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); } };
  const save = useMutation({ mutationFn: (configuration: RoomConfiguration) => services.roomConfigurator.saveConfiguration(snapshot.room.id, configuration), onSuccess: (data) => { queryClient.setQueryData(queryKeys.roomConfigurator(snapshot.room.id), data); form.reset(data.configuration); announce(`${snapshot.room.name} configuration saved.`); }, onError: (error: Error) => announce(error.message) });
  const submit = form.handleSubmit((values) => save.mutate(values), () => { setActiveTab('Configuration'); announce('Review the highlighted configuration fields before saving.'); });
  const selectRoom = (room: RoomDirectoryItem) => { if (room.id === snapshot.room.id) { closeDirectory(); return; } if (dirty) { setPendingRoom(room); } else { closeDirectory(); void navigate(`/admin/housings/${propertyId}/rooms?roomId=${encodeURIComponent(room.id)}`); } };
  const confirmSwitch = () => { const room = pendingRoom; setPendingRoom(null); if (!room) return; form.reset(snapshot.configuration); closeDirectory(); void navigate(`/admin/housings/${propertyId}/rooms?roomId=${encodeURIComponent(room.id)}`); };
  const selectTab = (index: number) => { const resolved = (index + tabs.length) % tabs.length; const tab = tabs[resolved]; if (!tab) return; setActiveTab(tab); window.setTimeout(() => tabRefs.current[resolved]?.focus(), 0); };
  const [deleteCurrentRoomOpen, setDeleteCurrentRoomOpen] = useState(false);

  return <div className="executive-dashboard room-configurator-page"><button ref={navToggleRef} className="dashboard-mobile-menu" type="button" aria-label="Open navigation" aria-controls="room-mobile-navigation" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>{sidebarOpen && <button type="button" className="dashboard-nav-scrim" aria-label="Close navigation" onClick={closeNav} />}<aside ref={navPanelRef} id="room-mobile-navigation" className={`dashboard-sidebar ${sidebarOpen ? 'dashboard-sidebar--open' : ''}`} role={sidebarOpen ? 'dialog' : undefined} aria-modal={sidebarOpen ? 'true' : undefined} aria-label={sidebarOpen ? 'Primary navigation menu' : undefined} onKeyDown={(event) => trap(event, navPanelRef.current)}><div className="dashboard-brand"><CasahostWordmark /></div><button ref={navCloseRef} className="dashboard-sidebar-close" type="button" aria-label="Close navigation" onClick={closeNav}><X size={18} /></button><nav aria-label="Primary navigation">{navigation.map(({ label, icon: Icon, to }) => <NavLink key={label} to={to} onClick={() => setSidebarOpen(false)} className={label === 'Villas' ? 'active' : ''}><Icon size={16} /><span>{label}</span></NavLink>)}</nav><button className="dashboard-collapse" type="button" onClick={() => announce('Compact navigation is available with saved workspace preferences.')}><ChevronLeft size={15} /> Collapse</button></aside>
    <header className="dashboard-topbar room-topbar"><div className="room-topbar-title"><h1>Room Directory &amp; Configurator</h1><nav aria-label="Breadcrumb"><button type="button" onClick={() => void navigate('/admin/housings')}>Villas</button><ChevronLeft size={9} /><button type="button" onClick={() => void navigate(`/admin/housings/${propertyId}`)}>{snapshot.property.name}</button><ChevronLeft size={9} /><span>{snapshot.room.floor}</span><ChevronLeft size={9} /><strong>{snapshot.room.name}</strong></nav></div><label className="global-search"><Search size={14} /><span className="sr-only">Search villas, clients, devices</span><input placeholder="Search villas, clients, devices…" /></label><button ref={summaryToggleRef} className="dashboard-context-toggle room-summary-trigger" type="button" aria-label="Open room summary" aria-controls="room-summary" aria-expanded={summaryOpen} onClick={() => setSummaryOpen(true)}><PanelRightOpen size={16} /><span>Summary</span><b>{dirty ? 1 : snapshot.room.deviceCount}</b></button><button className="notification-button" type="button" aria-label="View active notifications" onClick={() => announce('7 operational notifications are ready for review.')}><Bell size={18} /><span>7</span></button><button className="admin-identity" type="button" onClick={() => announce('Administrator profile controls are available from Settings.')}><AdminCrop /><span><strong>Admin</strong><small>Casahost Admin</small></span><ChevronDown size={13} /></button></header>
    <main className="room-workspace"><button ref={directoryToggleRef} className="room-directory-trigger" type="button" aria-label="Open room directory" aria-controls="room-directory" aria-expanded={directoryOpen} onClick={() => setDirectoryOpen(true)}><PanelLeftOpen size={15} /> Rooms</button>{directoryOpen && <button type="button" className="room-drawer-scrim" aria-label="Dismiss room directory" onClick={closeDirectory} />}<RoomDirectory snapshot={snapshot} open={directoryOpen} close={closeDirectory} onSelect={selectRoom} panelRef={directoryPanelRef} closeRef={directoryCloseRef} onKeyDown={(event) => trap(event, directoryPanelRef.current)} announce={announce} onOpenAdd={() => setAddModalOpen(true)} />
      <section className="room-center"><article className="room-hero"><RoomCrop position={snapshot.room.imagePosition} className="room-hero-image" /><div className="room-hero-copy"><header><h2>{snapshot.room.name}</h2><span>{snapshot.room.type}</span><button type="button" style={{ marginLeft: 'auto', border: '1px solid #ffcdd2', background: '#ffebee', color: '#d32f2f', padding: '4px 8px', borderRadius: 6, fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setDeleteCurrentRoomOpen(true)}><Trash2 size={12} /> Delete Room</button></header><dl><div><dt>Floor</dt><dd>{snapshot.room.floor.replace('Floor ', '')}</dd></div><div><dt>Zone Type</dt><dd>{snapshot.room.zone}</dd></div><div><dt>Area</dt><dd>{snapshot.room.areaSquareMetres} m²</dd></div><div><dt>Devices</dt><dd>{snapshot.room.deviceCount}</dd></div></dl><small>Backend room record loaded.</small></div></article>
        <div className="room-tabs-scroll" role="region" aria-label="Room configurator sections" tabIndex={0}><div className="room-tabs" role="tablist" aria-label="Room configurator">{tabs.map((tab, index) => <button ref={(node) => { tabRefs.current[index] = node; }} key={tab} type="button" role="tab" aria-selected={activeTab === tab} tabIndex={activeTab === tab ? 0 : -1} onClick={() => setActiveTab(tab)} onKeyDown={(event) => { if (event.key === 'ArrowRight') { event.preventDefault(); selectTab(index + 1); } else if (event.key === 'ArrowLeft') { event.preventDefault(); selectTab(index - 1); } else if (event.key === 'Home') { event.preventDefault(); selectTab(0); } else if (event.key === 'End') { event.preventDefault(); selectTab(tabs.length - 1); } }}>{tab}{tab === 'Devices' && ` (${snapshot.room.deviceCount})`}{tab === 'Automations' && ` (${snapshot.automations.length})`}</button>)}</div></div><div className="room-tabpanel" role="tabpanel">{activeTab === 'Configuration' ? <ConfigurationTab form={form} /> : activeTab === 'Devices' ? <DevicesTab snapshot={snapshot} announce={announce} /> : activeTab === 'Automations' ? <AutomationsTab snapshot={snapshot} announce={announce} /> : <ActivityTab snapshot={snapshot} />}</div>
      </section>
    </main>
    <AddRoomModal open={addModalOpen} onClose={() => setAddModalOpen(false)} rooms={snapshot.floors.flatMap((floor) => floor.rooms)} onCreate={createRoom} onUpdate={updateRoom} onDelete={deleteRoom} />
    {summaryOpen && <button type="button" className="room-drawer-scrim room-summary-scrim" aria-label="Dismiss room summary" onClick={closeSummary} />}<RoomSummaryRail snapshot={snapshot} open={summaryOpen} close={closeSummary} panelRef={summaryPanelRef} closeRef={summaryCloseRef} onKeyDown={(event) => trap(event, summaryPanelRef.current)} dirty={dirty} submitting={save.isPending} onSave={() => void submit()} onDiscard={() => setDiscardOpen(true)} />
    <footer className="dashboard-footer"><span>© 2025 Casahost. All rights reserved.</span><span>Casahost Admin v2.4.0</span><button type="button" onClick={() => announce(`${snapshot.room.name} data refreshed just now.`)}><span>Data updated 2 mins ago</span><RefreshCw size={11} /></button></footer><div className={`dashboard-toast ${statusMessage ? 'dashboard-toast--visible' : ''}`} role="status" aria-live="polite">{statusMessage}</div>
    <ConfirmDialog open={discardOpen} onOpenChange={setDiscardOpen} title="Discard room changes?" description="This restores the last configuration saved through the room repository. Physical device allocations are not affected." onConfirm={() => { form.reset(snapshot.configuration); announce('Unsaved configuration changes discarded.'); }} />
    <ConfirmDialog open={Boolean(pendingRoom)} onOpenChange={(open) => { if (!open) setPendingRoom(null); }} title="Switch rooms with unsaved changes?" description={`Your unsaved ${snapshot.room.name} configuration will be discarded before opening ${pendingRoom?.name ?? 'the selected room'}.`} onConfirm={confirmSwitch} />
    <ConfirmDialog open={deleteCurrentRoomOpen} onOpenChange={setDeleteCurrentRoomOpen} title={`Delete ${snapshot.room.name}?`} description="This permanently removes this room and unassigns hardware references." onConfirm={() => { setDeleteCurrentRoomOpen(false); void deleteRoom(snapshot.room.id); }} />
  </div>;
}

export function RoomConfiguratorPage() {
  const platform = useApplicationPlatform();
  const { houseId, propertyId, roomId } = useParams<{ houseId?: string; propertyId?: string; roomId?: string }>();
  const isMock = Boolean(platform.mock);
  const resolvedPropertyId = propertyId || houseId || (isMock ? roomId || 'house-oceanic' : '');
  const [searchParams] = useSearchParams();
  const selectedRoomId = searchParams.get('roomId') || undefined;
  const query = useRoomConfiguratorQuery(isMock && selectedRoomId ? selectedRoomId : resolvedPropertyId, isMock ? undefined : selectedRoomId);
  if (!resolvedPropertyId) return <RoomState error={new RepositoryError('VALIDATION', 'The Room Directory requires a property route.')} isMock={isMock} />;
  if (query.isPending) return <RoomState propertyId={resolvedPropertyId} isMock={isMock} />;
  if (query.isError) return <RoomState propertyId={resolvedPropertyId} isMock={isMock} error={query.error} retry={() => void query.refetch()} />;
  return <RoomConfiguratorContent key={query.data.room.id} propertyId={resolvedPropertyId} snapshot={query.data} />;
}
