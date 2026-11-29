import { useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  HardDrive,
  Home,
  Menu,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { CasahostWordmark } from '../components/casahost-wordmark';
import {
  evaluateOwnerDeviceAccess,
  resolveOwnerDevicePermission,
  type DeviceCommandCode,
  type DiagnosticStepTrace,
  type OwnerPolicyRule,
  type DeviceCapabilityId,
  type DeviceInstanceId,
  type HouseId,
} from '../types/domain';
import './permission-simulator-page.css';

type SimUser = {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly tenantId: string;
  readonly activeProperties: readonly string[];
};

type SimProperty = {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly tenantId: string;
};

type SimRoom = {
  readonly id: string;
  readonly propertyId: string;
  readonly name: string;
  readonly floor: string;
};

type SimDevice = {
  readonly instanceId: string;
  readonly propertyId: string;
  readonly roomId: string;
  readonly roomName: string;
  readonly displayName: string;
  readonly modelName: string;
  readonly modelCode: string;
  readonly category: string;
  readonly commands: readonly {
    readonly capabilityId: string;
    readonly code: DeviceCommandCode;
    readonly label: string;
    readonly risk: 'READ_ONLY' | 'STANDARD' | 'SENSITIVE' | 'ADMINISTRATIVE';
    readonly systemLocked?: boolean;
  }[];
  readonly isInstalled: boolean;
  readonly isHidden: boolean;
};

const SIM_USERS: readonly SimUser[] = [
  {
    id: 'user-youssef-benkirane',
    name: 'Youssef Benkirane',
    role: 'VIP_OWNER',
    tenantId: 'tenant-casahost-morocco',
    activeProperties: ['house-villa-oceanic', 'house-villa-noor'],
  },
  {
    id: 'user-karim-bennani',
    name: 'Karim Bennani',
    role: 'VIP_OWNER',
    tenantId: 'tenant-casahost-morocco',
    activeProperties: ['house-villa-azure'],
  },
  {
    id: 'user-fatima-zahra',
    name: 'Fatima Zahra',
    role: 'VIP_OWNER',
    tenantId: 'tenant-casahost-morocco',
    activeProperties: ['house-villa-noor'],
  },
  {
    id: 'user-sara-elmansouri',
    name: 'Sara El Mansouri',
    role: 'GUEST',
    tenantId: 'tenant-casahost-morocco',
    activeProperties: ['house-villa-noor'],
  },
  {
    id: 'user-cross-tenant-ext',
    name: 'Alexandre DuPont (External)',
    role: 'VIP_OWNER',
    tenantId: 'tenant-casahost-europe',
    activeProperties: ['house-villa-external'],
  },
];

const SIM_PROPERTIES: readonly SimProperty[] = [
  {
    id: 'house-villa-oceanic',
    name: 'Villa Oceanic',
    city: 'Casablanca, Morocco',
    tenantId: 'tenant-casahost-morocco',
  },
  {
    id: 'house-villa-noor',
    name: 'Villa Noor',
    city: 'Marrakech, Morocco',
    tenantId: 'tenant-casahost-morocco',
  },
  {
    id: 'house-villa-azure',
    name: 'Villa Azure',
    city: 'Tangier, Morocco',
    tenantId: 'tenant-casahost-morocco',
  },
  {
    id: 'house-villa-external',
    name: 'Villa Saint-Tropez (External Tenant)',
    city: 'Saint-Tropez, France',
    tenantId: 'tenant-casahost-europe',
  },
];

const SIM_ROOMS: readonly SimRoom[] = [
  { id: 'room-oceanic-entrance', propertyId: 'house-villa-oceanic', name: 'Entrance', floor: 'Ground floor' },
  { id: 'room-oceanic-master-suite', propertyId: 'house-villa-oceanic', name: 'Master Suite', floor: 'Floor 2' },
  { id: 'room-oceanic-grand-salon', propertyId: 'house-villa-oceanic', name: 'Grand Salon', floor: 'Floor 2' },
  { id: 'room-oceanic-kitchen', propertyId: 'house-villa-oceanic', name: 'Kitchen', floor: 'Floor 1' },
  { id: 'room-oceanic-utility', propertyId: 'house-villa-oceanic', name: 'Utility Room', floor: 'Floor 1' },
  { id: 'room-oceanic-restricted', propertyId: 'house-villa-oceanic', name: 'Private Vault (Restricted)', floor: 'Basement' },
  { id: 'room-noor-master-suite', propertyId: 'house-villa-noor', name: 'Master Suite', floor: 'Floor 1' },
  { id: 'room-azure-master-suite', propertyId: 'house-villa-azure', name: 'Master Suite', floor: 'Floor 2' },
];

const SIM_DEVICES: readonly SimDevice[] = [
  {
    instanceId: 'device-lock-entrance-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-entrance',
    roomName: 'Entrance',
    displayName: 'Main Entrance Smart Lock',
    modelName: 'Smart Door Lock Pro',
    modelCode: 'CH-SL500',
    category: 'SECURITY',
    commands: [
      { capabilityId: 'cap-lock', code: 'LOCK', label: 'Lock door', risk: 'SENSITIVE' },
      { capabilityId: 'cap-lock', code: 'UNLOCK', label: 'Unlock door', risk: 'SENSITIVE' },
      { capabilityId: 'cap-lock-admin', code: 'CONFIGURE_SECURITY', label: 'Configure lock security', risk: 'ADMINISTRATIVE', systemLocked: true },
      { capabilityId: 'cap-lock-admin', code: 'UPDATE_FIRMWARE', label: 'Update lock firmware', risk: 'ADMINISTRATIVE', systemLocked: true },
    ],
    isInstalled: true,
    isHidden: false,
  },
  {
    instanceId: 'device-ac-ms-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-master-suite',
    roomName: 'Master Suite',
    displayName: 'Master Suite Climate Control',
    modelName: 'AC Controller ClimateBridge',
    modelCode: 'CH-AC300',
    category: 'CLIMATE',
    commands: [
      { capabilityId: 'cap-ac', code: 'TURN_ON', label: 'Power On', risk: 'STANDARD' },
      { capabilityId: 'cap-ac', code: 'TURN_OFF', label: 'Power Off', risk: 'STANDARD' },
      { capabilityId: 'cap-ac', code: 'SET_TEMPERATURE', label: 'Set Temperature', risk: 'STANDARD' },
      { capabilityId: 'cap-ac', code: 'SET_MODE', label: 'Set Mode (Cool/Heat/Eco)', risk: 'STANDARD' },
      { capabilityId: 'cap-ac', code: 'SET_FAN_SPEED', label: 'Set Fan Speed', risk: 'STANDARD' },
    ],
    isInstalled: true,
    isHidden: false,
  },
  {
    instanceId: 'device-light-salon-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-grand-salon',
    roomName: 'Grand Salon',
    displayName: 'Grand Salon Architectural Lighting',
    modelName: 'Ceiling Light Controller',
    modelCode: 'CH-LC210',
    category: 'LIGHTING',
    commands: [
      { capabilityId: 'cap-light', code: 'TURN_ON', label: 'Turn On Lights', risk: 'STANDARD' },
      { capabilityId: 'cap-light', code: 'TURN_OFF', label: 'Turn Off Lights', risk: 'STANDARD' },
      { capabilityId: 'cap-light', code: 'SET_BRIGHTNESS', label: 'Set Dimming Level', risk: 'STANDARD' },
    ],
    isInstalled: true,
    isHidden: false,
  },
  {
    instanceId: 'device-presence-salon-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-grand-salon',
    roomName: 'Grand Salon',
    displayName: 'Grand Salon Presence Sensor',
    modelName: 'Presence & Motion Sensor',
    modelCode: 'CH-PS120',
    category: 'SENSORS',
    commands: [
      { capabilityId: 'cap-presence', code: 'READ_STATE', label: 'Read Occupancy State', risk: 'READ_ONLY' },
      { capabilityId: 'cap-presence', code: 'READ_EVENTS', label: 'Read Detection Telemetry', risk: 'READ_ONLY' },
    ],
    isInstalled: true,
    isHidden: false,
  },
  {
    instanceId: 'device-alarm-oceanic-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-entrance',
    roomName: 'Entrance',
    displayName: 'Perimeter Alarm Hub',
    modelName: 'Integrated Security Alarm',
    modelCode: 'CH-AL800',
    category: 'SECURITY',
    commands: [
      { capabilityId: 'cap-alarm', code: 'ARM', label: 'Arm System', risk: 'SENSITIVE' },
      { capabilityId: 'cap-alarm', code: 'DISARM', label: 'Disarm System', risk: 'SENSITIVE' },
      { capabilityId: 'cap-alarm-admin', code: 'CONFIGURE_SECURITY', label: 'Alarm Configuration', risk: 'ADMINISTRATIVE', systemLocked: true },
    ],
    isInstalled: true,
    isHidden: false,
  },
  {
    instanceId: 'device-gateway-oceanic-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-utility',
    roomName: 'Utility Room',
    displayName: 'Edge Controller Gateway',
    modelName: 'Industrial Edge Gateway',
    modelCode: 'CH-GW900',
    category: 'GATEWAY',
    commands: [
      { capabilityId: 'cap-gateway', code: 'VIEW_STATUS', label: 'View Health & Status', risk: 'READ_ONLY' },
      { capabilityId: 'cap-gateway-admin', code: 'RESTART_GATEWAY', label: 'Restart Edge Gateway', risk: 'ADMINISTRATIVE', systemLocked: true },
      { capabilityId: 'cap-gateway-admin', code: 'PAIR_DEVICE', label: 'Pair Zigbee Hardware', risk: 'ADMINISTRATIVE', systemLocked: true },
      { capabilityId: 'cap-gateway-admin', code: 'UPDATE_FIRMWARE', label: 'Update Gateway Firmware', risk: 'ADMINISTRATIVE', systemLocked: true },
    ],
    isInstalled: true,
    isHidden: false,
  },
  {
    instanceId: 'device-unassigned-warehouse-001',
    propertyId: 'house-villa-oceanic',
    roomId: 'room-oceanic-utility',
    roomName: 'Utility Room',
    displayName: 'Unassigned Dimmer Switch (Warehouse Stock)',
    modelName: 'Rotary Dimmer Module',
    modelCode: 'CH-DM100',
    category: 'LIGHTING',
    commands: [
      { capabilityId: 'cap-dimmer', code: 'TURN_ON', label: 'Turn On', risk: 'STANDARD' },
      { capabilityId: 'cap-dimmer', code: 'TURN_OFF', label: 'Turn Off', risk: 'STANDARD' },
    ],
    isInstalled: false,
    isHidden: false,
  },
];

const ALL_POSSIBLE_COMMANDS: readonly DeviceCommandCode[] = [
  'LOCK',
  'UNLOCK',
  'ARM',
  'DISARM',
  'TURN_ON',
  'TURN_OFF',
  'SET_TEMPERATURE',
  'SET_MODE',
  'SET_FAN_SPEED',
  'SET_BRIGHTNESS',
  'READ_STATE',
  'READ_EVENTS',
  'VIEW_STATUS',
  'UPDATE_FIRMWARE',
  'PAIR_DEVICE',
  'RESTART_GATEWAY',
  'CONFIGURE_SECURITY',
  'CONFIGURE_DEVICE',
];

export type PermissionSimulatorPageProps = {
  readonly adminRole?: string;
};

const AUTHORIZED_ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'OPERATIONS_ADMIN',
  'TECHNICAL_ADMIN',
  'ADMIN',
]);

export function PermissionSimulatorPage({
  adminRole = 'SUPER_ADMIN',
}: PermissionSimulatorPageProps) {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isAuthorizedAdmin = AUTHORIZED_ADMIN_ROLES.has(adminRole.toUpperCase());

  // Configuration State
  const [userId, setUserId] = useState<string>('user-youssef-benkirane');
  const [propertyId, setPropertyId] = useState<string>('house-villa-oceanic');
  const [roomId, setRoomId] = useState<string>('room-oceanic-entrance');
  const [deviceId, setDeviceId] = useState<string>('device-lock-entrance-001');
  const [commandCode, setCommandCode] = useState<DeviceCommandCode>('UNLOCK');

  // Chaos & Simulation Overrides
  const [overrideCrossTenant, setOverrideCrossTenant] = useState<boolean>(false);
  const [overrideNoMembership, setOverrideNoMembership] = useState<boolean>(false);
  const [overrideRoomOutOfScope, setOverrideRoomOutOfScope] = useState<boolean>(false);
  const [overrideUninstalled, setOverrideUninstalled] = useState<boolean>(false);
  const [overrideHidden, setOverrideHidden] = useState<boolean>(false);
  const [overrideTempFreeze, setOverrideTempFreeze] = useState<boolean>(false);
  const [explicitRuleSelection, setExplicitRuleSelection] = useState<'INHERIT' | 'ALLOW' | 'DENY'>('INHERIT');

  // Lookups
  const selectedUser = useMemo(() => SIM_USERS.find((u) => u.id === userId) ?? SIM_USERS[0]!, [userId]);
  const selectedProperty = useMemo(() => SIM_PROPERTIES.find((p) => p.id === propertyId) ?? SIM_PROPERTIES[0]!, [propertyId]);
  const availableRooms = useMemo(() => SIM_ROOMS.filter((r) => r.propertyId === propertyId), [propertyId]);
  const selectedRoom = useMemo(() => availableRooms.find((r) => r.id === roomId) ?? availableRooms[0] ?? SIM_ROOMS[0]!, [availableRooms, roomId]);
  const availableDevices = useMemo(() => SIM_DEVICES.filter((d) => d.propertyId === propertyId), [propertyId]);
  const selectedDevice = useMemo(() => availableDevices.find((d) => d.instanceId === deviceId) ?? availableDevices[0] ?? SIM_DEVICES[0]!, [availableDevices, deviceId]);

  // Derived membership and scope
  const isMember = useMemo(() => {
    if (overrideNoMembership) return false;
    return selectedUser.activeProperties.includes(selectedProperty.id);
  }, [overrideNoMembership, selectedUser, selectedProperty]);

  const isCrossTenant = useMemo(() => {
    if (overrideCrossTenant) return true;
    return selectedUser.tenantId !== selectedProperty.tenantId;
  }, [overrideCrossTenant, selectedUser, selectedProperty]);

  const roomInScope = useMemo(() => {
    if (overrideRoomOutOfScope) return false;
    if (selectedRoom.id === 'room-oceanic-restricted') return false;
    return selectedDevice.roomId === selectedRoom.id;
  }, [overrideRoomOutOfScope, selectedRoom, selectedDevice]);

  const isInstalled = useMemo(() => {
    if (overrideUninstalled) return false;
    return selectedDevice.isInstalled;
  }, [overrideUninstalled, selectedDevice]);

  const isHidden = useMemo(() => {
    if (overrideHidden) return true;
    return selectedDevice.isHidden;
  }, [overrideHidden, selectedDevice]);

  const isReadOnlyDevice = useMemo(() => {
    return selectedDevice.commands.every((c) => c.risk === 'READ_ONLY');
  }, [selectedDevice]);

  // Rules setup
  const rules: OwnerPolicyRule[] = useMemo(() => {
    if (explicitRuleSelection === 'INHERIT') return [];
    return [
      {
        id: `sim-rule-${selectedDevice.instanceId}-${commandCode}`,
        scope: {
          kind: 'CAPABILITY',
          houseId: selectedProperty.id as HouseId,
          deviceInstanceId: selectedDevice.instanceId as DeviceInstanceId,
          capabilityId: (selectedDevice.commands.find((c) => c.code === commandCode)?.capabilityId ?? 'cap-custom') as DeviceCapabilityId,
          command: commandCode,
        },
        decision: explicitRuleSelection,
      },
    ];
  }, [explicitRuleSelection, selectedDevice, selectedProperty, commandCode]);

  // Evaluation
  const supportedCommandCodes = useMemo(() => selectedDevice.commands.map((c) => c.code), [selectedDevice]);
  const safetyDeniedCommandCodes = useMemo(() => selectedDevice.commands.filter((c) => c.systemLocked).map((c) => c.code), [selectedDevice]);

  const evaluationResult = useMemo(() => {
    return resolveOwnerDevicePermission({
      userTenantId: selectedUser.tenantId,
      propertyTenantId: selectedProperty.tenantId,
      isCrossTenant,
      userIsPropertyMember: isMember,
      roomInScope,
      isDeviceInstalled: isInstalled,
      isDeviceHidden: isHidden,
      isReadOnlyDevice,
      houseId: selectedProperty.id,
      roomId: selectedDevice.roomId,
      deviceInstanceId: selectedDevice.instanceId,
      capabilityId: selectedDevice.commands.find((c) => c.code === commandCode)?.capabilityId ?? 'cap-eval',
      command: commandCode,
      supportedCommands: supportedCommandCodes,
      safetyDeniedCommands: safetyDeniedCommandCodes,
      rules,
      planDefault: 'ALLOW',
      roleDefault: 'ALLOW',
      temporaryRestriction: overrideTempFreeze
        ? { active: true, reason: 'Admin simulated temporary hardware safety hold' }
        : undefined,
    });
  }, [
    selectedUser,
    selectedProperty,
    isCrossTenant,
    isMember,
    roomInScope,
    isInstalled,
    isHidden,
    isReadOnlyDevice,
    selectedDevice,
    commandCode,
    supportedCommandCodes,
    safetyDeniedCommandCodes,
    rules,
    overrideTempFreeze,
  ]);

  // Complete device matrix evaluation
  const deviceSummary = useMemo(() => {
    return evaluateOwnerDeviceAccess(
      {
        instanceId: selectedDevice.instanceId,
        displayName: selectedDevice.displayName,
        modelName: selectedDevice.modelName,
        category: selectedDevice.category,
        roomId: selectedDevice.roomId,
        roomName: selectedDevice.roomName,
        commands: selectedDevice.commands,
        isInstalled,
        isHidden,
        isOnline: true,
      },
      {
        houseId: selectedProperty.id,
        userIsPropertyMember: isMember,
        userTenantId: selectedUser.tenantId,
        propertyTenantId: selectedProperty.tenantId,
        roomInScope,
        rules,
        planDefault: 'ALLOW',
        roleDefault: 'ALLOW',
        temporaryRestriction: overrideTempFreeze
          ? { active: true, reason: 'Admin simulated temporary hardware safety hold' }
          : undefined,
      }
    );
  }, [selectedDevice, selectedProperty, isMember, selectedUser, roomInScope, rules, overrideTempFreeze, isInstalled, isHidden]);

  if (!isAuthorizedAdmin) {
    return (
      <div className="executive-dashboard permission-simulator-page">
        <aside className="dashboard-sidebar">
          <div className="dashboard-brand">
            <CasahostWordmark />
          </div>
          <nav aria-label="Primary navigation">
            <NavLink to="/admin/dashboard">
              <Activity size={16} />
              <span>Overview</span>
            </NavLink>
            <NavLink to="/admin/housings">
              <Home size={16} />
              <span>Villas</span>
            </NavLink>
            <NavLink to="/admin/users">
              <Users size={16} />
              <span>Clients</span>
            </NavLink>
            <NavLink to="/admin/devices">
              <Cpu size={16} />
              <span>Devices</span>
            </NavLink>
          </nav>
        </aside>
        <header className="simulator-topbar">
          <div className="simulator-topbar__title">
            <button
              type="button"
              className="simulator-back-btn"
              onClick={() => {
                void navigate('/admin/users');
              }}
              aria-label="Back to directory"
            >
              <ArrowLeft size={16} />
            </button>
            <div>
              <h1>Permission Simulator &amp; Diagnostics</h1>
              <small>Administrative Diagnostics &amp; Policy Verification Tool</small>
            </div>
          </div>
        </header>
        <main className="simulator-main" style={{ gridTemplateColumns: '1fr', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="sim-card" style={{ maxWidth: 560, padding: 32, textAlign: 'center' }}>
            <div style={{ color: '#ef4444', display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
              <XCircle size={42} />
            </div>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px 0', color: '#17191d' }}>
              Diagnostic Access Restricted
            </h2>
            <p style={{ fontSize: 13, color: '#717784', margin: '0 0 20px 0', lineHeight: 1.5 }}>
              Access to the Permission Simulator is restricted to authorized Administrator roles (Super Admin, Operations Admin, Technical Admin). Current role: <strong>{adminRole}</strong> is not authorized to run policy diagnostics.
            </p>
            <button
              type="button"
              className="sim-reset-btn"
              style={{ margin: '0 auto', padding: '8px 16px', fontSize: 12 }}
              onClick={() => {
                void navigate('/admin/users');
              }}
            >
              Return to User Directory
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="executive-dashboard permission-simulator-page">
      {/* Mobile Navigation Trigger */}
      <button
        className="dashboard-mobile-menu"
        type="button"
        aria-label="Open navigation"
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen(true)}
      >
        <Menu size={20} />
      </button>

      {sidebarOpen && (
        <button
          type="button"
          className="dashboard-nav-scrim"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Admin Sidebar */}
      <aside className={`dashboard-sidebar ${sidebarOpen ? 'dashboard-sidebar--open' : ''}`}>
        <div className="dashboard-brand">
          <CasahostWordmark />
        </div>
        <button
          className="dashboard-sidebar-close"
          type="button"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        >
          <X size={18} />
        </button>
        <nav aria-label="Primary navigation">
          <NavLink to="/admin/dashboard">
            <Activity size={16} />
            <span>Overview</span>
          </NavLink>
          <NavLink to="/admin/housings">
            <Home size={16} />
            <span>Villas</span>
          </NavLink>
          <NavLink to="/admin/users" className="active">
            <Users size={16} />
            <span>Clients</span>
          </NavLink>
          <NavLink to="/admin/devices">
            <Cpu size={16} />
            <span>Devices</span>
          </NavLink>
        </nav>
      </aside>

      {/* Header Topbar */}
      <header className="simulator-topbar">
        <div className="simulator-topbar__title">
          <button
            type="button"
            className="simulator-back-btn"
            onClick={() => {
              void navigate('/admin/users');
            }}
            aria-label="Back to directory"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <h1>Permission Simulator &amp; Diagnostics</h1>
            <small>Deterministic Multi-Tenant Policy Evaluation Engine · CASAHOST Admin Diagnostic Tool</small>
          </div>
        </div>

        <div className="simulator-topbar__badges">
          <span className="sim-badge sim-badge--admin">
            <ShieldCheck size={13} />
            Admin Diagnostic Access
          </span>
          <span className="sim-badge sim-badge--tenant">
            <Server size={13} />
            Tenant: {selectedUser.tenantId}
          </span>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <main className="simulator-main">
        {/* Left Interactive Configuration Rail */}
        <section className="simulator-config-rail" aria-label="Simulation configuration">
          <div className="sim-rail-header">
            <h2>Simulation Parameters</h2>
            <button
              type="button"
              className="sim-reset-btn"
              onClick={() => {
                setOverrideCrossTenant(false);
                setOverrideNoMembership(false);
                setOverrideRoomOutOfScope(false);
                setOverrideUninstalled(false);
                setOverrideHidden(false);
                setOverrideTempFreeze(false);
                setExplicitRuleSelection('INHERIT');
              }}
            >
              <RefreshCw size={12} /> Reset Overrides
            </button>
          </div>

          {/* User Selector */}
          <div className="sim-field">
            <label htmlFor="sim-user-select">Subject User</label>
            <select
              id="sim-user-select"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
            >
              {SIM_USERS.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
            </select>
            <small className="sim-hint">
              Tenant: <code>{selectedUser.tenantId}</code>
            </small>
          </div>

          {/* Property Selector */}
          <div className="sim-field">
            <label htmlFor="sim-prop-select">Target Property</label>
            <select
              id="sim-prop-select"
              value={propertyId}
              onChange={(e) => {
                setPropertyId(e.target.value);
                const rooms = SIM_ROOMS.filter((r) => r.propertyId === e.target.value);
                if (rooms[0]) setRoomId(rooms[0].id);
                const devices = SIM_DEVICES.filter((d) => d.propertyId === e.target.value);
                if (devices[0]) setDeviceId(devices[0].instanceId);
              }}
            >
              {SIM_PROPERTIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.city}
                </option>
              ))}
            </select>
            <small className="sim-hint">
              Tenant: <code>{selectedProperty.tenantId}</code>
            </small>
          </div>

          {/* Room Selector */}
          <div className="sim-field">
            <label htmlFor="sim-room-select">Room / Resource Scope</label>
            <select
              id="sim-room-select"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
            >
              {availableRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.floor})
                </option>
              ))}
            </select>
          </div>

          {/* Device Selector */}
          <div className="sim-field">
            <label htmlFor="sim-device-select">Target Device</label>
            <select
              id="sim-device-select"
              value={deviceId}
              onChange={(e) => {
                setDeviceId(e.target.value);
                const d = availableDevices.find((item) => item.instanceId === e.target.value);
                if (d) {
                  setRoomId(d.roomId);
                  if (d.commands[0]) {
                    setCommandCode(d.commands[0].code);
                  }
                }
              }}
            >
              {availableDevices.map((d) => (
                <option key={d.instanceId} value={d.instanceId}>
                  {d.displayName} ({d.modelCode})
                </option>
              ))}
            </select>
          </div>

          {/* Command Selector */}
          <div className="sim-field">
            <label htmlFor="sim-command-select">Requested Command / Action</label>
            <select
              id="sim-command-select"
              value={commandCode}
              onChange={(e) => setCommandCode(e.target.value as DeviceCommandCode)}
            >
              <optgroup label="Supported by Selected Device">
                {selectedDevice.commands.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.label} ({c.risk})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Other Commands (Test Unsupported Scenarios)">
                {ALL_POSSIBLE_COMMANDS.filter((code) => !supportedCommandCodes.includes(code)).map((code) => (
                  <option key={code} value={code}>
                    {code} (Not Supported on {selectedDevice.modelCode})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Explicit Rule Override */}
          <div className="sim-field">
            <label htmlFor="sim-rule-select">Explicit Policy Rule Override</label>
            <select
              id="sim-rule-select"
              value={explicitRuleSelection}
              onChange={(e) => setExplicitRuleSelection(e.target.value as 'INHERIT' | 'ALLOW' | 'DENY')}
            >
              <option value="INHERIT">INHERIT (No explicit rule, use baseline)</option>
              <option value="ALLOW">EXPLICIT GRANT: ALLOW</option>
              <option value="DENY">EXPLICIT RESTRICTION: DENY</option>
            </select>
          </div>

          {/* Chaos & Boundary Overrides */}
          <fieldset className="sim-chaos-fieldset">
            <legend>Simulation Overrides (Diagnostic Only · Non-Persistent)</legend>
            <p className="sim-override-notice">
              Diagnostic simulation runs entirely in-memory. Overrides do NOT mutate or persist to database, repositories, or Spring Boot.
            </p>

            <label className="sim-checkbox-label">
              <input
                type="checkbox"
                checked={overrideCrossTenant}
                onChange={(e) => setOverrideCrossTenant(e.target.checked)}
              />
              <span>Force Cross-Tenant Mismatch</span>
            </label>

            <label className="sim-checkbox-label">
              <input
                type="checkbox"
                checked={overrideNoMembership}
                onChange={(e) => setOverrideNoMembership(e.target.checked)}
              />
              <span>Simulate Missing Property Membership</span>
            </label>

            <label className="sim-checkbox-label">
              <input
                type="checkbox"
                checked={overrideRoomOutOfScope}
                onChange={(e) => setOverrideRoomOutOfScope(e.target.checked)}
              />
              <span>Simulate Out-of-Scope Room Access</span>
            </label>

            <label className="sim-checkbox-label">
              <input
                type="checkbox"
                checked={overrideUninstalled}
                onChange={(e) => setOverrideUninstalled(e.target.checked)}
              />
              <span>Simulate Uninstalled / Decommissioned Hardware</span>
            </label>

            <label className="sim-checkbox-label">
              <input
                type="checkbox"
                checked={overrideHidden}
                onChange={(e) => setOverrideHidden(e.target.checked)}
              />
              <span>Simulate Hidden Hardware State</span>
            </label>

            <label className="sim-checkbox-label">
              <input
                type="checkbox"
                checked={overrideTempFreeze}
                onChange={(e) => setOverrideTempFreeze(e.target.checked)}
              />
              <span>Simulate Active Temporary Safety Hold</span>
            </label>
          </fieldset>
        </section>

        {/* Right Output & Diagnostics Panel */}
        <section className="simulator-results-panel" aria-label="Evaluation diagnostics">
          {/* Big Decision Hero Card */}
          <div
            className={`decision-hero ${
              evaluationResult.decision === 'ALLOW' ? 'decision-hero--allow' : 'decision-hero--deny'
            }`}
            role="region"
            aria-label="Evaluation outcome"
          >
            <div className="decision-hero__badge-row">
              <span className={`decision-pill decision-pill--${evaluationResult.decision.toLowerCase()}`}>
                {evaluationResult.decision === 'ALLOW' ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                {evaluationResult.decision}
              </span>
              <span className="reason-code-tag">
                Reason Code: <strong>{evaluationResult.reasonCode}</strong>
              </span>
              <span className="source-tag">
                Source: <strong>{evaluationResult.source}</strong>
              </span>
            </div>

            <h2 className="decision-hero__title">
              {evaluationResult.decision === 'ALLOW'
                ? `Authorized to execute ${commandCode} on ${selectedDevice.displayName}`
                : `Execution of ${commandCode} was strictly denied`}
            </h2>

            <p className="decision-hero__explanation">{evaluationResult.reason}</p>

            <div className="decision-hero__meta">
              <span>
                Subject: <strong>{selectedUser.name}</strong> ({selectedUser.role})
              </span>
              <span>
                Property: <strong>{selectedProperty.name}</strong>
              </span>
              <span>
                Device: <strong>{selectedDevice.displayName}</strong>
              </span>
              <span>
                Command: <code>{commandCode}</code>
              </span>
            </div>
          </div>

          {/* 9-Step Diagnostic Trace */}
          <div className="sim-card diagnostic-trace-card">
            <header className="sim-card__header">
              <h3>
                <Activity size={15} />
                Authorization Evaluation Pipeline Trace
              </h3>
              <span className="sim-count-badge">
                {evaluationResult.diagnosticTrace?.filter((t) => t.passed).length} /{' '}
                {evaluationResult.diagnosticTrace?.length} Checks Passed
              </span>
            </header>

            <div className="diagnostic-step-list">
              {evaluationResult.diagnosticTrace?.map((step: DiagnosticStepTrace, index: number) => (
                <div
                  key={step.stepName}
                  className={`trace-step ${step.passed ? 'trace-step--passed' : 'trace-step--failed'}`}
                >
                  <div className="trace-step__icon">
                    {step.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                  </div>
                  <div className="trace-step__content">
                    <div className="trace-step__head">
                      <strong>
                        {index + 1}. {step.stepName}
                      </strong>
                      <span className={`step-code-pill step-code-pill--${step.passed ? 'pass' : 'fail'}`}>
                        {step.code}
                      </span>
                    </div>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Live Device Capabilities Matrix */}
          <div className="sim-card capability-matrix-card">
            <header className="sim-card__header">
              <h3>
                <HardDrive size={15} />
                All Capabilities Matrix for {selectedDevice.displayName}
              </h3>
              <span className="sim-count-badge">
                {deviceSummary.allowedCommands.length} Allowed · {deviceSummary.deniedCommands.length} Denied
              </span>
            </header>

            <div className="capability-table-wrapper">
              <table className="capability-table">
                <thead>
                  <tr>
                    <th>Command Code</th>
                    <th>Label</th>
                    <th>Risk Tier</th>
                    <th>Effective Decision</th>
                    <th>Reason Code</th>
                    <th>Resolution Source</th>
                  </tr>
                </thead>
                <tbody>
                  {deviceSummary.commandEvaluations.map((cmd) => (
                    <tr
                      key={cmd.command}
                      className={cmd.command === commandCode ? 'row--highlighted' : ''}
                    >
                      <td>
                        <code>{cmd.command}</code>
                      </td>
                      <td>{cmd.label}</td>
                      <td>
                        <span className={`risk-pill risk-pill--${cmd.risk.toLowerCase()}`}>
                          {cmd.risk}
                        </span>
                      </td>
                      <td>
                        <span className={`decision-pill-sm decision-pill-sm--${cmd.decision.toLowerCase()}`}>
                          {cmd.decision}
                        </span>
                      </td>
                      <td>
                        <code>{cmd.reasonCode}</code>
                      </td>
                      <td>
                        <small>{cmd.source}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Owner Experience Live Preview */}
          <div className="sim-card preview-card">
            <header className="sim-card__header">
              <h3>
                <Smartphone size={15} />
                Owner Experience Preview (Mobile &amp; Web Platforms)
              </h3>
              <span className="sim-count-badge">Synchronized Resolver</span>
            </header>

            <div className="preview-grid">
              <div className="preview-kpi">
                <small>Visible to Owner</small>
                <strong>{deviceSummary.canView ? 'YES (Visible)' : 'NO (Hidden)'}</strong>
                <span>{deviceSummary.canView ? 'Device card appears in room grid' : 'Excluded from client UI'}</span>
              </div>

              <div className="preview-kpi">
                <small>Control Capability</small>
                <strong>{deviceSummary.canControl ? 'YES (Interactive)' : 'NO (Read-Only / Denied)'}</strong>
                <span>
                  {deviceSummary.canControl ? 'Interactive toggles & sliders active' : 'Controls locked / telemetry only'}
                </span>
              </div>

              <div className="preview-kpi">
                <small>Allowed Commands</small>
                <strong>{deviceSummary.allowedCommands.length}</strong>
                <span>
                  {deviceSummary.allowedCommands.length > 0
                    ? deviceSummary.allowedCommands.join(', ')
                    : 'None allowed'}
                </span>
              </div>

              <div className="preview-kpi">
                <small>Restricted Commands</small>
                <strong>{deviceSummary.deniedCommands.length}</strong>
                <span>
                  {deviceSummary.deniedCommands.length > 0
                    ? deviceSummary.deniedCommands.join(', ')
                    : 'Zero restrictions'}
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
