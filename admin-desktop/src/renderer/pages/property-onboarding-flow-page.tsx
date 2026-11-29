import { useState, useEffect } from 'react';
import { useNavigate, useParams, useLocation, NavLink } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2, ChevronRight, AlertTriangle, Cpu, Home, Layers,
  Radio, Sparkles, Plus, Check, RefreshCw,
  Search, Bell, Copy, MoreHorizontal, Zap, Snowflake, ShieldCheck,
  SlidersHorizontal, Box, Siren, Building2, HardDrive,
  ChevronLeft, Menu, X, House, Users, type LucideIcon
} from 'lucide-react';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import type { OnboardingRoom, OnboardingControllerNode, OnboardingControllableDevice } from '../repositories/interfaces';
import villaStrip from '../assets/images/dashboard-villas-strip.png';
import dashboardAssetStrip from '../assets/images/dashboard-kpis-admin-strip.png';
import { CasahostWordmark } from '../components/casahost-wordmark';
import { Footer } from '../components/layout/footer';
import { OnboardingStepper } from '../components/onboarding-stepper';
import './dashboard-page.css';
import './housings-portfolio-page.css';
import './property-onboarding-page.css';
import './plan-tier-page.css';

interface ExtendedControllerNode extends OnboardingControllerNode {
  readonly connectivity?: string;
  readonly roomName?: string;
  readonly configurationVersion?: number;
  readonly appliedConfigurationVersion?: number;
  readonly lastSeen?: string;
}

interface ExtendedPropertyDetails {
  readonly ready: boolean;
  readonly name: string;
  readonly code: string;
  readonly ownerName: string;
  readonly location: string;
  readonly status: string;
  readonly imagePosition?: number;
  readonly contractStart?: string;
}

interface CapabilityItem {
  readonly capabilityCode: string;
}

const navigation: readonly { readonly label: string; readonly icon: LucideIcon; readonly to: string }[] = [
  { label: 'Overview', icon: House, to: '/admin/dashboard' },
  { label: 'Villas', icon: Building2, to: '/admin/housings' },
  { label: 'Clients', icon: Users, to: '/admin/users' },
  { label: 'Devices', icon: HardDrive, to: '/admin/devices' },
];

function AdminCrop() {
  return <span aria-hidden="true" className="portfolio-admin-crop" style={{ backgroundImage: `url(${dashboardAssetStrip})`, backgroundPosition: '100% center' }} />;
}

function VillaCrop({ position = 0 }: { readonly position?: number }) {
  return <span aria-hidden="true" style={{ display: 'block', width: '100%', height: 116, borderRadius: 8, backgroundImage: `url(${villaStrip})`, backgroundPosition: `${position * 25}% center`, backgroundSize: 'cover' }} />;
}

const DEVICE_TYPES_WITH_CAPABILITIES: Record<string, { label: string; defaultCaps: string[]; category: string; icon: LucideIcon; color: string; bg: string }> = {
  LIGHT: { label: 'Smart Light', defaultCaps: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'], category: 'Lighting', icon: Zap, color: '#D97706', bg: '#FEF3C7' },
  AIR_CONDITIONER: { label: 'Air Conditioner', defaultCaps: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'], category: 'Climate', icon: Snowflake, color: '#2563EB', bg: '#DBEAFE' },
  DOOR_LOCK: { label: 'Smart Lock', defaultCaps: ['LOCK', 'UNLOCK'], category: 'Security', icon: ShieldCheck, color: '#7C3AED', bg: '#EDE9FE' },
  CURTAIN: { label: 'Smart Curtain', defaultCaps: ['OPEN', 'CLOSE', 'SET_POSITION'], category: 'Comfort', icon: SlidersHorizontal, color: '#9333EA', bg: '#F3E8FF' },
  HEATING: { label: 'Heating Controller', defaultCaps: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE'], category: 'Climate', icon: Zap, color: '#DC2626', bg: '#FEE2E2' },
  TEMPERATURE_SENSOR: { label: 'Temperature & Humidity Sensor', defaultCaps: ['READ_TEMPERATURE', 'READ_HUMIDITY'], category: 'Sensor', icon: Radio, color: '#059669', bg: '#D1FAE5' },
  PRESENCE_SENSOR: { label: 'Presence Sensor', defaultCaps: ['READ_PRESENCE'], category: 'Sensor', icon: Radio, color: '#059669', bg: '#D1FAE5' },
  GAS_SENSOR: { label: 'Gas Leak Detector', defaultCaps: ['READ_GAS'], category: 'Safety', icon: Siren, color: '#DC2626', bg: '#FEE2E2' },
  SMOKE_SENSOR: { label: 'Smoke Detector', defaultCaps: ['READ_SMOKE'], category: 'Safety', icon: Siren, color: '#DC2626', bg: '#FEE2E2' },
  ENERGY_METER: { label: 'Smart Energy Meter', defaultCaps: ['READ_POWER', 'READ_ENERGY', 'READ_VOLTAGE'], category: 'Energy', icon: Zap, color: '#0284C7', bg: '#E0F2FE' },
};

const BINDING_TYPES = ['RELAY', 'IR', 'MOTOR', 'SERVO', 'GPIO_DIGITAL', 'GPIO_ANALOG', 'I2C'];

function ActionsDropdown({ items }: { readonly items: readonly { readonly label: string; readonly action: () => void }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        aria-label="Actions menu"
        onClick={() => setOpen((current) => !current)}
        style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', color: '#717784' }}
      >
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 4, background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 100, minWidth: 130, overflow: 'hidden' }}>
          {items.map(({ label, action }) => (
            <button
              key={label}
              type="button"
              onClick={() => { setOpen(false); action(); }}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', background: 'none', border: 'none', fontSize: 12, color: '#17191d', cursor: 'pointer' }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PropertyOnboardingFlowPage() {
  const { houseId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { services } = useApplicationPlatform();

  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Determine active step from current URL route
  const currentPath = location.pathname;
  let activeStep = 3;
  if (currentPath.includes('/onboarding/property')) activeStep = 1;
  else if (currentPath.includes('/onboarding/plan')) activeStep = 2;
  else if (currentPath.includes('/onboarding/controllers')) activeStep = 3;
  else if (currentPath.includes('/onboarding/devices')) activeStep = 4;
  else if (currentPath.includes('/onboarding/bindings')) activeStep = 5;
  else if (currentPath.includes('/onboarding/activation')) activeStep = 6;

  // Real backend activation readiness query
  const { data: readiness, refetch: refetchReadiness } = useQuery({
    queryKey: ['activation-readiness', houseId],
    queryFn: () => services.onboarding.getActivationReadiness(houseId),
    enabled: Boolean(houseId && houseId !== 'new'),
    refetchInterval: 5000,
  });

  // Real backend queries for rooms, controllers, and devices
  const { data: rooms = [], isPending: isRoomsPending } = useQuery({
    queryKey: ['onboarding-rooms', houseId],
    queryFn: () => services.onboarding.getRooms(houseId),
    enabled: Boolean(houseId && houseId !== 'new'),
  });

  const { data: controllers = [], isPending: isControllersPending } = useQuery({
    queryKey: ['onboarding-controllers', houseId],
    queryFn: () => services.onboarding.getControllerNodes(houseId),
    enabled: Boolean(houseId && houseId !== 'new'),
  });

  const { data: devices = [], isPending: isDevicesPending } = useQuery({
    queryKey: ['onboarding-devices', houseId],
    queryFn: () => services.onboarding.getControllableDevices(houseId),
    enabled: Boolean(houseId && houseId !== 'new'),
  });

  // State for forms & modals
  const [controllerModalOpen, setControllerModalOpen] = useState(false);
  const [newCtrlName, setNewCtrlName] = useState('');
  const [newCtrlType, setNewCtrlType] = useState('RASPBERRY_PI');
  const [newCtrlRoomId, setNewCtrlRoomId] = useState<number | null>(null);
  const [newCtrlProvisioningMode, setNewCtrlProvisioningMode] = useState<'PHYSICAL' | 'SIMULATION'>('SIMULATION');
  const [newCtrlHardwareAssetId, setNewCtrlHardwareAssetId] = useState<number | null>(null);

  const { data: availableHardwareAssets = [] } = useQuery({
    queryKey: ['available-hardware-assets', newCtrlType],
    queryFn: () => services.onboarding.getAvailableHardwareAssets(newCtrlType),
    enabled: controllerModalOpen && newCtrlProvisioningMode === 'PHYSICAL',
  });

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDeviceId, setEditingDeviceId] = useState<number | null>(null);
  const [devName, setDevName] = useState('');
  const [devType, setDevType] = useState('LIGHT');
  const [devRoomId, setDevRoomId] = useState<number | null>(null);
  const [devCtrlId, setDevCtrlId] = useState<number | null>(null);

  const [bindingModalOpen, setBindingModalOpen] = useState(false);
  const [bindingDeviceId, setBindingDeviceId] = useState<number | null>(null);
  const [bindingType, setBindingType] = useState('RELAY');
  const [bindingConfig, setBindingConfig] = useState('{"channel": 1}');

  const [provisioningModalOpen, setProvisioningModalOpen] = useState(false);
  const [provisioningCtrl, setProvisioningCtrl] = useState<OnboardingControllerNode | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState('');

  const announce = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4000);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      announce(`Copied: ${text}`);
    } catch {
      announce(`Text: ${text}`);
    }
  };

  // Real API Mutations
  const createControllerMutation = useMutation({
    mutationFn: () => services.onboarding.createControllerNode(houseId, { name: newCtrlName, controllerType: newCtrlType, roomId: newCtrlRoomId, provisioningMode: newCtrlProvisioningMode, hardwareAssetId: newCtrlProvisioningMode === 'PHYSICAL' ? newCtrlHardwareAssetId : null }),
    onSuccess: () => {
      setControllerModalOpen(false);
      setNewCtrlName('');
      setNewCtrlRoomId(null);
      setNewCtrlProvisioningMode('SIMULATION');
      setNewCtrlHardwareAssetId(null);
      void queryClient.invalidateQueries({ queryKey: ['onboarding-controllers', houseId] });
      void refetchReadiness();
      announce('Controller node configured successfully.');
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const deleteControllerMutation = useMutation({
    mutationFn: (id: number) => services.onboarding.deleteControllerNode(houseId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['onboarding-controllers', houseId] });
      void refetchReadiness();
      announce('Controller node deleted.');
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const saveDeviceMutation = useMutation({
    mutationFn: () => {
      const selectedTypeInfo = DEVICE_TYPES_WITH_CAPABILITIES[devType] || DEVICE_TYPES_WITH_CAPABILITIES.LIGHT;
      const caps = (selectedTypeInfo?.defaultCaps || ['TURN_ON', 'TURN_OFF']).map((code) => ({ capabilityCode: code, valueType: 'ACTION' }));
      if (editingDeviceId) {
        return services.onboarding.updateControllableDevice(houseId, editingDeviceId, { displayName: devName, deviceType: devType, roomId: devRoomId, controllerNodeId: devCtrlId, capabilities: caps });
      }
      return services.onboarding.createControllableDevice(houseId, { displayName: devName, deviceType: devType, roomId: devRoomId, controllerNodeId: devCtrlId, capabilities: caps });
    },
    onSuccess: () => {
      setDeviceModalOpen(false);
      setEditingDeviceId(null);
      setDevName('');
      void queryClient.invalidateQueries({ queryKey: ['onboarding-devices', houseId] });
      void refetchReadiness();
      announce('Controllable device saved.');
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const deleteDeviceMutation = useMutation({
    mutationFn: (id: number) => services.onboarding.deleteControllableDevice(houseId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['onboarding-devices', houseId] });
      void refetchReadiness();
      announce('Device deleted.');
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const saveBindingMutation = useMutation({
    mutationFn: () => {
      if (!bindingDeviceId) throw new Error('No device selected for binding');
      return services.onboarding.saveDeviceBinding(bindingDeviceId, bindingType, bindingConfig);
    },
    onSuccess: () => {
      setBindingModalOpen(false);
      setBindingDeviceId(null);
      void queryClient.invalidateQueries({ queryKey: ['onboarding-devices', houseId] });
      void refetchReadiness();
      announce('Technical device binding updated.');
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const activatePropertyMutation = useMutation({
    mutationFn: () => services.onboarding.activatePropertyDirect(houseId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['housings-portfolio'] });
      void queryClient.invalidateQueries({ queryKey: ['housings'] });
      void queryClient.invalidateQueries({ queryKey: ['activation-readiness', houseId] });
      announce('Property activated successfully! Transitioned to LIVE status.');
      void navigate('/admin/housings');
    },
    onError: (err: Error) => setActionError(err.message),
  });

  // Compute backend-derived step completion state
  let completedMaxStep = 1;
  if (rooms.length > 0) completedMaxStep = Math.max(completedMaxStep, 2);
  if (controllers.length > 0) completedMaxStep = Math.max(completedMaxStep, 3);
  if (devices.length > 0) completedMaxStep = Math.max(completedMaxStep, 4);
  const isBindingsComplete = Boolean(
    readiness?.bindings?.ready ||
    (readiness?.bindings?.configuredCount && devices.length > 0 && readiness.bindings.configuredCount >= devices.length)
  );
  if (isBindingsComplete) completedMaxStep = Math.max(completedMaxStep, 5);
  if (readiness?.property?.status === 'LIVE' || (readiness?.configurationReady && isBindingsComplete)) completedMaxStep = 6;

  // Route Guard Effect: If user manually typed a future step URL when prior steps are incomplete, redirect to first incomplete step.
  useEffect(() => {
    if (!houseId || houseId === 'new' || houseId === 'draft-property-setup' || isRoomsPending || isControllersPending || isDevicesPending) return;
    if (activeStep > completedMaxStep + 1) {
      const redirectStep = Math.min(completedMaxStep + 1, 6);
      const targetSegment = redirectStep === 1 ? 'property' : redirectStep === 2 ? 'plan' : redirectStep === 3 ? 'controllers' : redirectStep === 4 ? 'devices' : redirectStep === 5 ? 'bindings' : 'activation';
      void navigate(`/admin/housings/${houseId}/onboarding/${targetSegment}`, { replace: true });
    }
  }, [activeStep, completedMaxStep, houseId, isControllersPending, isDevicesPending, isRoomsPending, navigate]);

  // Calculated Real Dynamic Statistics
  const configuredControllersCount = controllers.filter((c: OnboardingControllerNode) => c.status === 'ACTIVE').length;
  const onlineControllersCount = controllers.filter((c: OnboardingControllerNode) => (c as ExtendedControllerNode).connectivity === 'ONLINE').length;
  const notReadyControllersCount = controllers.length - onlineControllersCount;

  const controlDevicesCount = devices.filter((d: OnboardingControllableDevice) => d.deviceType !== 'SMOKE_SENSOR' && d.deviceType !== 'GAS_SENSOR' && d.deviceType !== 'TEMPERATURE_SENSOR' && d.deviceType !== 'PRESENCE_SENSOR' && d.deviceType !== 'ENERGY_METER').length;
  const sensorDevicesCount = devices.length - controlDevicesCount;
  const boundDevicesCount = readiness?.bindings?.configuredCount || 0;
  const assignedToControllerCount = devices.filter((d: OnboardingControllableDevice) => Boolean(d.controllerNodeId)).length;

  const propDetails = readiness?.property as ExtendedPropertyDetails | undefined;

  return (
    <div className="property-onboarding" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', overflow: 'visible', background: 'var(--color-casahost-canvas)' }}>
      {/* 1. Left Navigation Sidebar */}
      <button className="dashboard-mobile-menu" type="button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
        <Menu size={20} />
      </button>

      {sidebarOpen && <button type="button" className="dashboard-nav-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}

      <aside className={`dashboard-sidebar ${sidebarOpen ? 'dashboard-sidebar--open' : ''}`}>
        <div className="dashboard-brand">
          <CasahostWordmark />
        </div>
        <button className="dashboard-sidebar-close" type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>
          <X size={18} />
        </button>
        <nav aria-label="Primary navigation">
          {navigation.map(({ label, icon: Icon, to }) => (
            <NavLink key={label} to={to} onClick={() => setSidebarOpen(false)} className={label === 'Villas' ? 'active' : ''}>
              <Icon size={16} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <button className="dashboard-collapse" type="button">
          <ChevronLeft size={15} /> Collapse
        </button>
      </aside>

      {/* 2. Top Header Bar */}
      <header className="dashboard-topbar">
        <h1 style={{ margin: '0 auto 0 0', fontSize: 20, fontWeight: 700, color: '#17191D' }}>Onboard Property</h1>
        <label className="global-search">
          <Search size={14} />
          <span className="sr-only">Search villas, clients, devices</span>
          <input placeholder="Search villas, clients, devices…" />
        </label>
        <button className="notification-button" type="button" aria-label="Notifications">
          <Bell size={18} />
          <span>7</span>
        </button>
        <button className="admin-identity" type="button">
          <AdminCrop />
          <span>
            <strong>Admin</strong>
            <small>Casahost Admin</small>
          </span>
        </button>
      </header>

      {/* 3. Main Content Workspace */}
      <main className="onboarding-main" style={{ gridColumn: 2, gridRow: 2, background: '#FCFCFD', padding: '16px 20px', minWidth: 0, overflowX: 'hidden' }}>
        {/* Unified Shared Onboarding Stepper Bar */}
        <OnboardingStepper activeStep={activeStep} houseId={houseId} completedMaxStep={completedMaxStep} />

        {actionError && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={16} />
            <span style={{ flex: 1 }}>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} style={{ background: 'none', border: 'none', color: '#991B1B', fontWeight: 700, cursor: 'pointer' }}>Dismiss</button>
          </div>
        )}

        {rooms.length === 0 && (activeStep === 3 || activeStep === 4) && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: 10, padding: '16px 20px', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
              <AlertTriangle size={18} style={{ color: '#DC2626' }} />
              <strong style={{ fontSize: 13, color: '#991B1B' }}>No rooms are configured for this property.</strong>
            </div>
            <p style={{ margin: '0 0 10px', fontSize: 12, color: '#7F1D1D' }}>
              You must define property details and select at least one room in Step 1 before configuring controller nodes or controllable devices.
            </p>
            <button
              type="button"
              onClick={() => void navigate(`/admin/housings/${houseId}/onboarding/property`)}
              style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 6, padding: '7px 14px', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              ← Back to Property & Rooms
            </button>
          </div>
        )}

        {/* STEP 3: CONTROLLER NODES WORKSPACE (Matching Controll nodes.png) */}
        {activeStep === 3 && (
          <div className="onboarding-workspace" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 330px', gap: 16, alignItems: 'start' }}>
            <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
              {/* Header & Add Button */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#17191D' }}>Controller Nodes</h2>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#717784' }}>Configure the CASAHOST controllers that will operate the rooms and equipment in this property.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setControllerModalOpen(true)}
                  style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 8, padding: '8px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, boxShadow: '0 2px 6px rgba(255,90,10,0.25)', flexShrink: 0 }}
                >
                  <Plus size={15} /> Add Controller
                </button>
              </div>

              {/* 4 Main KPI Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 14, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 11, fontWeight: 600 }}>
                    <span>Total Controllers</span>
                    <Cpu size={16} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 22, fontWeight: 800, color: '#17191D', margin: '6px 0 2px' }}>{controllers.length}</strong>
                  <small style={{ color: '#717784', fontSize: 10 }}>controllers</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 14, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 11, fontWeight: 600 }}>
                    <span>Configured Controllers</span>
                    <CheckCircle2 size={16} style={{ color: '#20B15A' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 22, fontWeight: 800, color: '#17191D', margin: '6px 0 2px' }}>{configuredControllersCount}</strong>
                  <small style={{ color: '#717784', fontSize: 10 }}>configured</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 14, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 11, fontWeight: 600 }}>
                    <span>Online Controllers</span>
                    <Radio size={16} style={{ color: '#0284C7' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 22, fontWeight: 800, color: '#17191D', margin: '6px 0 2px' }}>{onlineControllersCount}</strong>
                  <small style={{ color: '#717784', fontSize: 10 }}>online</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 14, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 11, fontWeight: 600 }}>
                    <span>Not Ready</span>
                    <AlertTriangle size={16} style={{ color: '#FF5A0A' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 22, fontWeight: 800, color: '#17191D', margin: '6px 0 2px' }}>{notReadyControllersCount}</strong>
                  <small style={{ color: '#717784', fontSize: 10 }}>controllers</small>
                </article>
              </div>

              {/* Main Controller Table */}
              <div style={{ background: '#ffffff', borderRadius: 11, border: '1px solid #E6E8EC', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#F8F9FA', borderBottom: '1px solid #E6E8EC', textAlign: 'left', color: '#717784', fontSize: 11, fontWeight: 700 }}>
                      <th style={{ padding: '10px 14px' }}>Controller</th>
                      <th style={{ padding: '10px 14px' }}>Type</th>
                      <th style={{ padding: '10px 14px' }}>Controller Key</th>
                      <th style={{ padding: '10px 14px' }}>Coverage / Assigned Devices</th>
                      <th style={{ padding: '10px 14px' }}>Configuration</th>
                      <th style={{ padding: '10px 14px' }}>Connectivity</th>
                      <th style={{ padding: '10px 14px' }}>Readiness</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {controllers.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: 'center', padding: '36px 16px', color: '#717784' }}>
                          <Box size={28} style={{ color: '#99A0AE', marginBottom: 8 }} />
                          <div style={{ fontWeight: 600, color: '#17191D', fontSize: 13, marginBottom: 4 }}>No controller nodes configured yet.</div>
                          <div style={{ fontSize: 12, color: '#717784', marginBottom: 14 }}>Add the CASAHOST controller nodes that will operate this property.</div>
                          <button
                            type="button"
                            onClick={() => setControllerModalOpen(true)}
                            style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 6, padding: '7px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                          >
                            <Plus size={14} /> Add Controller
                          </button>
                        </td>
                      </tr>
                    ) : (
                      controllers.map((ctrl: OnboardingControllerNode) => {
                        const extCtrl = ctrl as ExtendedControllerNode;
                        const assignedDevs = devices.filter((d: OnboardingControllableDevice) => d.controllerNodeId === ctrl.id);
                        const isOnline = extCtrl.connectivity === 'ONLINE';
                        const roomName = extCtrl.roomName || 'Property Level';
                        const configVer = extCtrl.configurationVersion || 1;
                        const appliedVer = extCtrl.appliedConfigurationVersion;
                        const lastSeenStr = extCtrl.lastSeen || 'Never seen';
                        return (
                          <tr key={ctrl.id} style={{ borderBottom: '1px solid #E6E8EC' }}>
                            <td style={{ padding: '12px 14px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <Box size={20} style={{ color: '#717784' }} />
                                <div>
                                  <strong style={{ display: 'block', color: '#17191D', fontSize: 12 }}>{ctrl.name}</strong>
                                  <span style={{ color: '#717784', fontSize: 11 }}>{roomName}</span>
                                </div>
                              </div>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <span style={{ background: ctrl.controllerType === 'RASPBERRY_PI' ? '#DCFCE7' : '#DBEAFE', color: ctrl.controllerType === 'RASPBERRY_PI' ? '#15803D' : '#1D4ED8', padding: '3px 8px', borderRadius: 10, fontSize: 10, fontWeight: 700 }}>
                                {ctrl.controllerType}
                              </span>
                            </td>
                            <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontSize: 11, color: '#17191D' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span>{ctrl.controllerKey}</span>
                                <button type="button" onClick={() => void copyText(ctrl.controllerKey)} aria-label="Copy key" style={{ background: 'none', border: 'none', color: '#717784', cursor: 'pointer', padding: 2 }}>
                                  <Copy size={12} />
                                </button>
                              </div>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <strong style={{ display: 'block', color: '#17191D' }}>{assignedDevs.length} devices</strong>
                              <span style={{ color: '#717784', fontSize: 11 }}>{roomName}</span>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <strong style={{ display: 'block', color: '#17191D' }}>v{configVer}</strong>
                              <span style={{ color: '#717784', fontSize: 11 }}>Applied {appliedVer ? `v${appliedVer}` : '—'}</span>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <span style={{ background: isOnline ? '#DCFCE7' : '#F3F4F6', color: isOnline ? '#15803D' : '#4B5563', padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 700 }}>
                                {isOnline ? 'ONLINE' : 'OFFLINE'}
                              </span>
                              <div style={{ color: '#717784', fontSize: 10, marginTop: 2 }}>{lastSeenStr}</div>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <span style={{ background: isOnline ? '#DCFCE7' : '#FFF4ED', color: isOnline ? '#15803D' : '#FF5A0A', padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 700 }}>
                                {isOnline ? 'READY' : 'NOT READY'}
                              </span>
                              <div style={{ color: '#717784', fontSize: 10, marginTop: 2 }}>{isOnline ? 'Acknowledged' : 'Not acknowledged'}</div>
                            </td>
                            <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                              <ActionsDropdown
                                items={[
                                  { label: 'View Details', action: () => { setProvisioningCtrl(ctrl); setProvisioningModalOpen(true); } },
                                  { label: 'Edit Controller', action: () => announce(`Editing ${ctrl.name}`) },
                                  { label: 'Configure', action: () => { setProvisioningCtrl(ctrl); setProvisioningModalOpen(true); } },
                                  { label: 'Decommission', action: () => deleteControllerMutation.mutate(ctrl.id) },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                <div style={{ padding: '10px 14px', background: '#ffffff', borderTop: '1px solid #E6E8EC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#717784' }}>
                  <span>Showing 1 to {controllers.length} of {controllers.length} controllers</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <button type="button" disabled style={{ background: '#F8F9FA', border: '1px solid #E6E8EC', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'not-allowed' }}>&lt;</button>
                    <span style={{ background: '#FFF4ED', border: '1px solid #FF5A0A', color: '#FF5A0A', borderRadius: 6, padding: '3px 8px', fontWeight: 700, fontSize: 11 }}>1</span>
                    <button type="button" disabled style={{ background: '#F8F9FA', border: '1px solid #E6E8EC', borderRadius: 6, padding: '3px 8px', fontSize: 11, cursor: 'not-allowed' }}>&gt;</button>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Rail: Property Setup & Controller Status */}
            <aside style={{ display: 'grid', gap: 14, width: 330, alignContent: 'start' }}>
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#17191D' }}>Property Setup</h3>
                  <span style={{ color: '#20B15A', fontSize: 10, fontWeight: 600 }}>● Live Preview</span>
                </div>
                <VillaCrop position={propDetails?.imagePosition || 0} />
                <div style={{ fontSize: 11, display: 'grid', gap: 7, marginTop: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Property Name</span>
                    <strong style={{ color: '#17191D' }}>{readiness?.property?.name || 'Villa Casablanca'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Property Code</span>
                    <strong style={{ color: '#17191D', fontFamily: 'monospace' }}>{readiness?.property?.code || 'VCA-001'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Location</span>
                    <strong style={{ color: '#17191D' }}>{readiness?.property?.location || 'Casablanca, Morocco'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Owner</span>
                    <strong style={{ color: '#17191D' }}>{readiness?.property?.ownerName || 'Owner A'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Contract Start</span>
                    <strong style={{ color: '#17191D' }}>{propDetails?.contractStart || '12 May 2025'}</strong>
                  </div>
                </div>

                {/* 4 Summary Tiles */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 14, paddingTop: 14, borderTop: '1px solid #E6E8EC' }}>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Rooms</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#FF5A0A' }}>{rooms.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Controllers</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#0284C7' }}>{controllers.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Devices</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#0284C7' }}>{devices.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Bindings</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#17191D' }}>{boundDevicesCount}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                </div>
              </div>

              {/* Controller Status List Card */}
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Controller Status</h3>
                <div style={{ display: 'grid', gap: 6 }}>
                  {controllers.length === 0 ? (
                    <div style={{ fontSize: 11, color: '#717784' }}>No controllers configured yet.</div>
                  ) : (
                    controllers.map((ctrl: OnboardingControllerNode) => (
                      <div key={ctrl.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8F9FA', borderRadius: 6, padding: '7px 9px', fontSize: 11 }}>
                        <span style={{ fontWeight: 600, color: '#17191D' }}>{ctrl.name}</span>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <span style={{ background: ctrl.controllerType === 'RASPBERRY_PI' ? '#DCFCE7' : '#DBEAFE', color: ctrl.controllerType === 'RASPBERRY_PI' ? '#15803D' : '#1D4ED8', padding: '1px 5px', borderRadius: 6, fontSize: 9, fontWeight: 700 }}>
                            {ctrl.controllerType}
                          </span>
                          <span style={{ background: '#F3F4F6', color: '#4B5563', padding: '1px 5px', borderRadius: 6, fontSize: 9, fontWeight: 700 }}>
                            OFFLINE
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'grid', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => void navigate(`/admin/housings/${houseId}/onboarding/devices`)}
                  style={{ width: '100%', background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 8, padding: '11px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, boxShadow: '0 4px 12px rgba(255,90,10,0.3)' }}
                >
                  Save & Continue <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => void navigate('/admin/housings')}
                  style={{ width: '100%', background: 'none', border: 'none', color: '#FF5A0A', fontSize: 11, fontWeight: 700, cursor: 'pointer', textAlign: 'center', padding: 4 }}
                >
                  Save & Exit
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 4: CONTROLLABLE DEVICES & EQUIPMENT WORKSPACE (Matching device & equipemenets step.png) */}
        {activeStep === 4 && (
          <div className="onboarding-workspace" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 330px', gap: 16, alignItems: 'start' }}>
            <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
              {/* Header & Add Button */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#17191D' }}>Controllable Devices & Equipment</h2>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#717784' }}>Add the lights, climate systems, curtains, locks and sensors CASAHOST will manage.</p>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditingDeviceId(null); setDevName(''); setDeviceModalOpen(true); }}
                  style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 8, padding: '8px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, boxShadow: '0 2px 6px rgba(255,90,10,0.25)', flexShrink: 0 }}
                >
                  <Plus size={15} /> Add Device
                </button>
              </div>

              {/* 5 KPI Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 10 }}>
                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 12, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 10, fontWeight: 600 }}>
                    <span>Total Devices</span>
                    <Layers size={14} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#17191D', margin: '4px 0 2px' }}>{devices.length}</strong>
                  <small style={{ color: '#717784', fontSize: 9 }}>devices</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 12, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 10, fontWeight: 600 }}>
                    <span>Control Devices</span>
                    <Zap size={14} style={{ color: '#D97706' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#17191D', margin: '4px 0 2px' }}>{controlDevicesCount}</strong>
                  <small style={{ color: '#717784', fontSize: 9 }}>controllable</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 12, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 10, fontWeight: 600 }}>
                    <span>Sensors</span>
                    <Radio size={14} style={{ color: '#059669' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#17191D', margin: '4px 0 2px' }}>{sensorDevicesCount}</strong>
                  <small style={{ color: '#717784', fontSize: 9 }}>sensors</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 12, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 10, fontWeight: 600 }}>
                    <span>Configured</span>
                    <CheckCircle2 size={14} style={{ color: '#20B15A' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#17191D', margin: '4px 0 2px' }}>{devices.length}</strong>
                  <small style={{ color: '#717784', fontSize: 9 }}>configured</small>
                </article>

                <article style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 10, padding: 12, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 10, fontWeight: 600 }}>
                    <span>Not Ready</span>
                    <AlertTriangle size={14} style={{ color: '#FF5A0A' }} />
                  </div>
                  <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#17191D', margin: '4px 0 2px' }}>{devices.length}</strong>
                  <small style={{ color: '#717784', fontSize: 9 }}>devices</small>
                </article>
              </div>

              {/* Main Content Grouped BY REAL BACKEND ROOM */}
              <div style={{ display: 'grid', gap: 16 }}>
                {rooms.length === 0 ? (
                  <div style={{ background: '#ffffff', borderRadius: 11, padding: 32, border: '1px dashed #E6E8EC', textAlign: 'center' }}>
                    <Home size={32} style={{ color: '#99A0AE', marginBottom: 8 }} />
                    <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#17191D' }}>No rooms configured</h3>
                    <p style={{ margin: 0, fontSize: 12, color: '#717784' }}>Please configure rooms in Step 1 to assign controllable equipment.</p>
                  </div>
                ) : (
                  rooms.map((room: OnboardingRoom) => {
                    const roomDevs = devices.filter((d: OnboardingControllableDevice) => d.roomId === room.id);
                    return (
                      <div key={room.id} style={{ background: '#ffffff', borderRadius: 11, border: '1px solid #E6E8EC', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 14px', borderBottom: '1px solid #E6E8EC', display: 'flex', alignItems: 'center', gap: 8, background: '#ffffff' }}>
                          <Home size={16} style={{ color: '#9333EA' }} />
                          <strong style={{ fontSize: 13, color: '#17191D' }}>{room.name}</strong>
                          <span style={{ fontSize: 11, color: '#717784' }}>({roomDevs.length} devices)</span>
                        </div>

                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                          <thead>
                            <tr style={{ background: '#F8F9FA', borderBottom: '1px solid #E6E8EC', textAlign: 'left', color: '#717784', fontSize: 11, fontWeight: 700 }}>
                              <th style={{ padding: '10px 14px' }}>Device</th>
                              <th style={{ padding: '10px 14px' }}>Type</th>
                              <th style={{ padding: '10px 14px' }}>Controller</th>
                              <th style={{ padding: '10px 14px' }}>Capabilities</th>
                              <th style={{ padding: '10px 14px' }}>Status</th>
                              <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {roomDevs.length === 0 ? (
                              <tr>
                                <td colSpan={6} style={{ padding: '18px 14px', color: '#717784', textAlign: 'center', fontSize: 11 }}>
                                  No devices added to {room.name} yet.
                                </td>
                              </tr>
                            ) : (
                              roomDevs.map((dev: OnboardingControllableDevice) => {
                                const typeInfo = DEVICE_TYPES_WITH_CAPABILITIES[dev.deviceType] || DEVICE_TYPES_WITH_CAPABILITIES.LIGHT!;
                                const Icon = typeInfo.icon;
                                const ctrl = controllers.find((c: OnboardingControllerNode) => c.id === dev.controllerNodeId);
                                return (
                                  <tr key={dev.id} style={{ borderBottom: '1px solid #E6E8EC' }}>
                                    <td style={{ padding: '10px 14px' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <span style={{ background: typeInfo.bg, color: typeInfo.color, padding: 5, borderRadius: 6, display: 'inline-flex' }}>
                                          <Icon size={13} />
                                        </span>
                                        <strong style={{ color: '#17191D', fontSize: 12 }}>{dev.displayName}</strong>
                                      </div>
                                    </td>
                                    <td style={{ padding: '10px 14px' }}>
                                      <span style={{ background: typeInfo.bg, color: typeInfo.color, padding: '2px 7px', borderRadius: 8, fontSize: 10, fontWeight: 700 }}>
                                        {dev.deviceType}
                                      </span>
                                    </td>
                                    <td style={{ padding: '10px 14px', color: '#17191D', fontSize: 11 }}>
                                      {ctrl ? ctrl.name : 'Unassigned'}
                                    </td>
                                    <td style={{ padding: '10px 14px', color: '#17191D', fontSize: 11, fontWeight: 600 }}>
                                      {dev.capabilities?.length || 2}
                                    </td>
                                    <td style={{ padding: '10px 14px' }}>
                                      <span style={{ background: '#FFF4ED', color: '#FF5A0A', padding: '2px 7px', borderRadius: 8, fontSize: 10, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                        <i style={{ width: 5, height: 5, borderRadius: '50%', background: '#FF5A0A' }} /> BINDING PENDING
                                      </span>
                                    </td>
                                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                                      <ActionsDropdown
                                        items={[
                                          { label: 'View Details', action: () => announce(`Viewing ${dev.displayName}`) },
                                          {
                                            label: 'Edit Device',
                                            action: () => {
                                              setEditingDeviceId(dev.id);
                                              setDevName(dev.displayName);
                                              setDevType(dev.deviceType);
                                              setDevRoomId(dev.roomId || null);
                                              setDevCtrlId(dev.controllerNodeId || null);
                                              setDeviceModalOpen(true);
                                            },
                                          },
                                          { label: 'Configure Binding', action: () => void navigate(`/admin/housings/${houseId}/onboarding/bindings`) },
                                          { label: 'Decommission', action: () => deleteDeviceMutation.mutate(dev.id) },
                                        ]}
                                      />
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>

                        <div style={{ padding: '8px 14px', background: '#ffffff', borderTop: '1px solid #E6E8EC' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDeviceId(null);
                              setDevName('');
                              setDevRoomId(room.id);
                              setDeviceModalOpen(true);
                            }}
                            style={{ background: 'none', border: 'none', color: '#FF5A0A', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                          >
                            + Add Device to {room.name}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Rail: Property Summary & Assignment Status */}
            <aside style={{ display: 'grid', gap: 14, width: 330, alignContent: 'start' }}>
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#17191D' }}>Property Summary</h3>
                  <span style={{ color: '#20B15A', fontSize: 10, fontWeight: 600 }}>● Live Preview</span>
                </div>
                <VillaCrop position={propDetails?.imagePosition || 0} />
                <div style={{ fontSize: 11, display: 'grid', gap: 7, marginTop: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Property Name</span>
                    <strong style={{ color: '#17191D' }}>{readiness?.property?.name || 'Villa Casablanca'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Property Code</span>
                    <strong style={{ color: '#17191D', fontFamily: 'monospace' }}>{readiness?.property?.code || 'VCA-001'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Location</span>
                    <strong style={{ color: '#17191D' }}>{readiness?.property?.location || 'Casablanca, Morocco'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Owner</span>
                    <strong style={{ color: '#17191D' }}>{readiness?.property?.ownerName || 'Owner A'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#717784' }}>Contract Start</span>
                    <strong style={{ color: '#17191D' }}>{propDetails?.contractStart || '12 May 2025'}</strong>
                  </div>
                </div>

                {/* 4 Summary Tiles */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 14, paddingTop: 14, borderTop: '1px solid #E6E8EC' }}>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Rooms</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#FF5A0A' }}>{rooms.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Controllers</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#0284C7' }}>{controllers.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Devices</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#0284C7' }}>{devices.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                  <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: '#717784' }}>Bindings</div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#17191D' }}>{boundDevicesCount}/{devices.length}</strong>
                    <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                  </div>
                </div>
              </div>

              {/* Room Distribution List */}
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Room Distribution</h3>
                <div style={{ display: 'grid', gap: 8 }}>
                  {rooms.map((rm: OnboardingRoom) => {
                    const cnt = devices.filter((d: OnboardingControllableDevice) => d.roomId === rm.id).length;
                    return (
                      <div key={rm.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                        <span style={{ color: '#17191D', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Home size={13} style={{ color: '#9333EA' }} /> {rm.name}
                        </span>
                        <strong style={{ color: '#717784' }}>{cnt} devices</strong>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Assignment Status Card */}
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Assignment Status</h3>
                <div style={{ display: 'grid', gap: 10, fontSize: 11 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#717784' }}>Devices assigned to controller</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: '#17191D' }}>{assignedToControllerCount} / {devices.length}</strong>
                      <CheckCircle2 size={13} style={{ color: '#20B15A' }} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#717784' }}>Bindings configured</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: '#17191D' }}>{boundDevicesCount} / {devices.length}</strong>
                      <AlertTriangle size={13} style={{ color: '#FF5A0A' }} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#717784' }}>Capabilities set</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: '#17191D' }}>{boundDevicesCount} / {devices.length}</strong>
                      <AlertTriangle size={13} style={{ color: '#FF5A0A' }} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'grid', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => void navigate(`/admin/housings/${houseId}/onboarding/bindings`)}
                  style={{ width: '100%', background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 8, padding: '11px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, boxShadow: '0 4px 12px rgba(255,90,10,0.3)' }}
                >
                  Save & Continue <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => void navigate('/admin/housings')}
                  style={{ width: '100%', background: 'none', border: 'none', color: '#FF5A0A', fontSize: 11, fontWeight: 700, cursor: 'pointer', textAlign: 'center', padding: 4 }}
                >
                  Save & Exit
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 5: TECHNICAL BINDINGS & CAPABILITIES WORKSPACE (Matching Binding & capabilities.png) */}
        {activeStep === 5 && (
          <div className="onboarding-workspace" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 330px', gap: 16, alignItems: 'start' }}>
            <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
              {/* Header & Controls */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#17191D' }}>Technical Bindings & Capabilities</h2>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#717784' }}>Map each logical device to the technical endpoint handled by its controller and verify its supported actions.</p>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                  <select style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 6, padding: '6px 10px', fontSize: 11, color: '#17191D', fontWeight: 600 }}>
                    <option value="controller">Group by Controller</option>
                    <option value="room">Group by Room</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void refetchReadiness()}
                    style={{ background: '#ffffff', border: '1px solid #E6E8EC', color: '#15803D', borderRadius: 6, padding: '6px 12px', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
                  >
                    Validate All <Check size={13} />
                  </button>
                </div>
              </div>

              {/* Main Content Grouped BY CONTROLLER NODE */}
              <div style={{ display: 'grid', gap: 16 }}>
                {controllers.length === 0 ? (
                  <div style={{ background: '#ffffff', borderRadius: 11, padding: 32, border: '1px dashed #E6E8EC', textAlign: 'center' }}>
                    <Cpu size={32} style={{ color: '#99A0AE', marginBottom: 8 }} />
                    <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#17191D' }}>No controllers assigned</h3>
                    <p style={{ margin: 0, fontSize: 12, color: '#717784' }}>Please configure controller nodes in Step 3 to map technical device bindings.</p>
                  </div>
                ) : (
                  controllers.map((ctrl: OnboardingControllerNode) => {
                    const ctrlDevs = devices.filter((d: OnboardingControllableDevice) => d.controllerNodeId === ctrl.id);
                    return (
                      <div key={ctrl.id} style={{ background: '#ffffff', borderRadius: 11, border: '1px solid #E6E8EC', overflow: 'hidden' }}>
                        <div style={{ padding: '12px 14px', borderBottom: '1px solid #E6E8EC', display: 'flex', alignItems: 'center', gap: 8, background: '#ffffff' }}>
                          <strong style={{ fontSize: 13, color: '#17191D' }}>Controller {ctrl.name}</strong>
                          <span style={{ background: ctrl.controllerType === 'RASPBERRY_PI' ? '#DCFCE7' : '#DBEAFE', color: ctrl.controllerType === 'RASPBERRY_PI' ? '#15803D' : '#1D4ED8', padding: '2px 7px', borderRadius: 8, fontSize: 10, fontWeight: 700 }}>
                            {ctrl.controllerType}
                          </span>
                        </div>

                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                          <thead>
                            <tr style={{ background: '#F8F9FA', borderBottom: '1px solid #E6E8EC', textAlign: 'left', color: '#717784', fontSize: 11, fontWeight: 700 }}>
                              <th style={{ padding: '10px 14px' }}>Device</th>
                              <th style={{ padding: '10px 14px' }}>Type</th>
                              <th style={{ padding: '10px 14px' }}>Capabilities</th>
                              <th style={{ padding: '10px 14px' }}>Binding & Configuration</th>
                              <th style={{ padding: '10px 14px' }}>Status</th>
                              <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ctrlDevs.length === 0 ? (
                              <tr>
                                <td colSpan={6} style={{ padding: '18px 14px', color: '#717784', textAlign: 'center', fontSize: 11 }}>
                                  No devices mapped to {ctrl.name} yet.
                                </td>
                              </tr>
                            ) : (
                              ctrlDevs.map((dev: OnboardingControllableDevice) => {
                                const typeInfo = DEVICE_TYPES_WITH_CAPABILITIES[dev.deviceType] || DEVICE_TYPES_WITH_CAPABILITIES.LIGHT!;
                                const Icon = typeInfo.icon;
                                const caps = dev.capabilities?.length ? dev.capabilities.map((c: CapabilityItem) => c.capabilityCode) : typeInfo.defaultCaps;
                                return (
                                  <tr key={dev.id} style={{ borderBottom: '1px solid #E6E8EC' }}>
                                    <td style={{ padding: '10px 14px' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <span style={{ background: typeInfo.bg, color: typeInfo.color, padding: 5, borderRadius: 6, display: 'inline-flex' }}>
                                          <Icon size={13} />
                                        </span>
                                        <strong style={{ color: '#17191D', fontSize: 12 }}>{dev.displayName}</strong>
                                      </div>
                                    </td>
                                    <td style={{ padding: '10px 14px' }}>
                                      <span style={{ background: typeInfo.bg, color: typeInfo.color, padding: '2px 7px', borderRadius: 8, fontSize: 10, fontWeight: 700 }}>
                                        {dev.deviceType}
                                      </span>
                                    </td>
                                    <td style={{ padding: '10px 14px' }}>
                                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                        {caps.map((cp: string) => (
                                          <span key={cp} style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 5px', borderRadius: 4, fontSize: 9, fontWeight: 600 }}>
                                            {cp}
                                          </span>
                                        ))}
                                      </div>
                                    </td>
                                    <td style={{ padding: '10px 14px' }}>
                                      {dev.bindingType ? (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                          <span style={{ background: '#F3F4F6', color: '#374151', padding: '2px 5px', borderRadius: 4, fontSize: 9, fontWeight: 700, fontFamily: 'monospace' }}>
                                            {dev.bindingType}
                                          </span>
                                          <span style={{ color: '#17191D', fontSize: 11 }}>
                                            {(() => {
                                              try {
                                                const cfg = JSON.parse(dev.bindingConfig || '{}') as Record<string, string | number | boolean>;
                                                if (cfg.channel !== undefined) return `Channel ${String(cfg.channel)} (Simulated)`;
                                                if (cfg.pin !== undefined) return `Pin ${String(cfg.pin)}`;
                                                return dev.bindingConfig || 'Configured';
                                              } catch {
                                                return dev.bindingConfig || 'Configured';
                                              }
                                            })()}
                                          </span>
                                        </div>
                                      ) : (
                                        <span style={{ color: '#99A0AE', fontSize: 11, fontStyle: 'italic' }}>Not configured</span>
                                      )}
                                    </td>
                                    <td style={{ padding: '10px 14px' }}>
                                      {dev.bindingType ? (
                                        <span style={{ color: '#20B15A', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                          <i style={{ width: 5, height: 5, borderRadius: '50%', background: '#20B15A' }} /> READY
                                        </span>
                                      ) : (
                                        <span style={{ color: '#DC2626', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                          <i style={{ width: 5, height: 5, borderRadius: '50%', background: '#DC2626' }} /> MISSING
                                        </span>
                                      )}
                                    </td>
                                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                                      <ActionsDropdown
                                        items={[
                                          {
                                            label: 'Configure Binding',
                                            action: () => {
                                              setBindingDeviceId(dev.id);
                                              setBindingModalOpen(true);
                                            },
                                          },
                                          { label: 'Rebind / Remove', action: () => deleteDeviceMutation.mutate(dev.id) },
                                        ]}
                                      />
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>

                        <div style={{ padding: '8px 14px', background: '#ffffff', borderTop: '1px solid #E6E8EC' }}>
                          <button
                            type="button"
                            onClick={() => {
                              if (ctrlDevs[0]) {
                                setBindingDeviceId(ctrlDevs[0].id);
                                setBindingModalOpen(true);
                              } else {
                                announce('No device assigned to this controller node yet.');
                              }
                            }}
                            style={{ background: 'none', border: 'none', color: '#FF5A0A', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                          >
                            + Add Device Binding
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Rail: Commissioning Readiness & Controller Connectivity */}
            <aside style={{ display: 'grid', gap: 14, width: 330, alignContent: 'start' }}>
              {/* Commissioning Readiness Card */}
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <h3 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Commissioning Readiness</h3>
                <div style={{ display: 'grid', gap: 10, fontSize: 11 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#717784' }}>Controller Assignments</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: '#17191D' }}>{assignedToControllerCount} / {devices.length}</strong>
                      <CheckCircle2 size={13} style={{ color: '#20B15A' }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#717784' }}>Capabilities Valid</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: '#17191D' }}>{devices.length} / {devices.length}</strong>
                      <CheckCircle2 size={13} style={{ color: '#20B15A' }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#717784' }}>Bindings Configured</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: '#17191D' }}>{boundDevicesCount} / {devices.length}</strong>
                      <CheckCircle2 size={13} style={{ color: '#20B15A' }} />
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid #E6E8EC', paddingTop: 10, marginTop: 2 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                      <strong style={{ color: '#17191D' }}>Configuration Ready</strong>
                      <strong style={{ color: '#17191D' }}>{readiness?.readinessScore || 100}%</strong>
                    </div>
                    <div style={{ background: '#F3F4F6', height: 7, borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ background: '#20B15A', height: '100%', width: `${readiness?.readinessScore || 100}%`, borderRadius: 4 }} />
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid #E6E8EC', paddingTop: 8, fontSize: 10, color: '#D97706' }}>
                    <span style={{ fontWeight: 600 }}>Operational Status</span>
                    <div style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <i style={{ width: 5, height: 5, borderRadius: '50%', background: '#FF5A0A' }} /> Awaiting controllers to connect
                    </div>
                  </div>
                </div>
              </div>

              {/* Controller Connectivity Card */}
              <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Controller Connectivity</h3>
                <div style={{ display: 'grid', gap: 8 }}>
                  {controllers.map((ctrl: OnboardingControllerNode) => {
                    const extCtrl = ctrl as ExtendedControllerNode;
                    return (
                      <div key={ctrl.id} style={{ background: '#F8F9FA', borderRadius: 6, padding: 8, fontSize: 11 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <strong style={{ color: '#17191D' }}>{ctrl.name}</strong>
                          <span style={{ background: '#F3F4F6', color: '#4B5563', padding: '1px 5px', borderRadius: 6, fontSize: 9, fontWeight: 700 }}>
                            OFFLINE
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784' }}>
                          <span>Desired <strong style={{ color: '#17191D' }}>v{extCtrl.configurationVersion || 1}</strong></span>
                          <span>Applied <strong style={{ color: '#17191D' }}>—</strong></span>
                        </div>
                        <div style={{ color: '#717784', fontSize: 9, marginTop: 3 }}>Last seen Never</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'grid', gap: 8 }}>
                <button
                  type="button"
                  disabled={!isBindingsComplete}
                  onClick={() => {
                    if (!isBindingsComplete) {
                      announce('Configure all required device bindings before activation.');
                      return;
                    }
                    void navigate(`/admin/housings/${houseId}/onboarding/activation`);
                  }}
                  style={{
                    width: '100%',
                    background: !isBindingsComplete ? '#E6E8EC' : '#FF5A0A',
                    color: !isBindingsComplete ? '#99A0AE' : '#ffffff',
                    border: 'none',
                    borderRadius: 8,
                    padding: '11px 16px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: !isBindingsComplete ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    boxShadow: !isBindingsComplete ? 'none' : '0 4px 12px rgba(255,90,10,0.3)',
                  }}
                >
                  Review & Activate <ChevronRight size={15} />
                </button>
                {!isBindingsComplete && (
                  <div style={{ fontSize: 11, color: '#DC2626', textAlign: 'center', marginTop: 2, fontWeight: 600 }}>
                    {devices.length - boundDevicesCount} required device binding{devices.length - boundDevicesCount > 1 ? 's' : ''} missing before activation.
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void navigate('/admin/housings')}
                  style={{ width: '100%', background: 'none', border: 'none', color: '#FF5A0A', fontSize: 11, fontWeight: 700, cursor: 'pointer', textAlign: 'center', padding: 4 }}
                >
                  Save & Exit
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 6: ACTIVATION REVIEW WORKSPACE (Matching activation.png) */}
        {activeStep === 6 && (
          <div style={{ display: 'grid', gap: 16 }}>
            {/* Main 3-Column Top Grid */}
            <div className="onboarding-workspace" style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.2fr 330px', gap: 16, alignItems: 'start' }}>
              {/* Left Column: Activation Readiness Checklist */}
              <section style={{ background: '#ffffff', borderRadius: 11, padding: 18, border: '1px solid #E6E8EC', minWidth: 0 }}>
                <h2 style={{ fontSize: 15, margin: '0 0 3px', fontWeight: 700, color: '#17191D' }}>Activation Readiness</h2>
                <p style={{ margin: '0 0 14px', fontSize: 11, color: '#717784' }}>Review the configuration summary and ensure everything is ready for activation.</p>

                <div style={{ display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Property Details</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>{readiness?.property?.name || 'Villa Casablanca'} • Owner {readiness?.property?.ownerName || 'A'} • {readiness?.property?.location || 'Casablanca, Morocco'}</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Rooms & Spaces</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>{rooms.length} rooms configured • {rooms.map((r: OnboardingRoom) => r.name).join(' • ') || 'Bedroom • Kitchen'}</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Controller Nodes</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>{controllers.length} controllers configured • {controllers.map((c: OnboardingControllerNode) => c.name + ' – ' + c.controllerType).join(' • ') || 'A1 – Raspberry Pi • A2 – ESP32'}</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Devices & Equipment</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>{devices.length} devices configured • {controlDevicesCount} control devices • {sensorDevicesCount} sensors</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Capabilities</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>All devices have valid capabilities • {devices.length} / {devices.length} capabilities set</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Technical Bindings</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>All devices are mapped to controllers • {boundDevicesCount} / {devices.length} bindings configured</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#FFF4ED' }}>
                    <AlertTriangle size={15} style={{ color: '#FF5A0A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Controller Connectivity</strong>
                      <span style={{ color: '#FF5A0A', fontSize: 10, fontWeight: 600 }}>Controllers are offline • Awaiting connection to HiveMQ</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, padding: '7px 9px', borderRadius: 6, background: '#F8F9FA' }}>
                    <CheckCircle2 size={15} style={{ color: '#20B15A', marginTop: 1, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', color: '#17191D' }}>Owner Access</strong>
                      <span style={{ color: '#717784', fontSize: 10 }}>Owner access configured • PIN configured • Membership active</span>
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 12, fontSize: 10, color: '#717784', display: 'flex', alignItems: 'center', gap: 5 }}>
                  ⓘ Configuration ready to be activated.
                </div>
              </section>

              {/* Center Column: Score Circle, Banner & Activation CTA */}
              <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
                {/* 3 Top Summary Cards */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: 10, alignItems: 'stretch' }}>
                  <div style={{ background: '#ffffff', borderRadius: 10, padding: 14, border: '1px solid #E6E8EC', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    <div style={{ fontSize: 10, color: '#20B15A', fontWeight: 700 }}>Configuration Ready</div>
                    <strong style={{ display: 'block', fontSize: 24, fontWeight: 800, color: '#17191D', margin: '4px 0' }}>{readiness?.readinessScore || 100}%</strong>
                    <div style={{ fontSize: 9, color: '#717784' }}>All mandatory checks completed.</div>
                    <span style={{ background: '#DCFCE7', color: '#15803D', padding: '2px 7px', borderRadius: 8, fontSize: 9, fontWeight: 700, marginTop: 6, alignSelf: 'center' }}>
                      READY
                    </span>
                  </div>

                  {/* Center SVG Circle Gauge Card */}
                  <div style={{ background: '#ffffff', borderRadius: 10, padding: 14, border: '1px solid #E6E8EC', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ position: 'relative', width: 90, height: 90 }}>
                      <svg width="90" height="90" viewBox="0 0 100 100">
                        <circle cx="50" cy="50" r="42" fill="none" stroke="#E6E8EC" strokeWidth="8" />
                        <circle
                          cx="50"
                          cy="50"
                          r="42"
                          fill="none"
                          stroke="#20B15A"
                          strokeWidth="8"
                          strokeDasharray="264"
                          strokeDashoffset={`${264 - (264 * (readiness?.readinessScore || 100)) / 100}`}
                          strokeLinecap="round"
                          transform="rotate(-90 50 50)"
                        />
                      </svg>
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                        <strong style={{ fontSize: 20, fontWeight: 800, color: '#17191D' }}>{readiness?.readinessScore || 100}%</strong>
                      </div>
                    </div>
                    <strong style={{ display: 'block', fontSize: 11, color: '#17191D', marginTop: 4 }}>Configuration Score</strong>
                    <span style={{ fontSize: 10, color: '#717784' }}>6 / 6 completed</span>
                  </div>

                  <div style={{ background: '#ffffff', borderRadius: 10, padding: 14, border: '1px solid #E6E8EC', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    <div style={{ fontSize: 10, color: '#FF5A0A', fontWeight: 700 }}>Operational Ready</div>
                    <strong style={{ display: 'block', fontSize: 24, fontWeight: 800, color: '#17191D', margin: '4px 0' }}>0%</strong>
                    <div style={{ fontSize: 9, color: '#717784' }}>Controllers offline.</div>
                    <span style={{ background: '#FFF4ED', color: '#FF5A0A', padding: '2px 7px', borderRadius: 8, fontSize: 9, fontWeight: 700, marginTop: 6, alignSelf: 'center' }}>
                      AWAITING HARDWARE
                    </span>
                  </div>
                </div>

                {/* Informational Alert Banner */}
                <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E40AF', borderRadius: 9, padding: '10px 14px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 8 }}>
                  ⓘ You can activate the property now. It will be fully operational once controllers come online and acknowledge their configurations.
                </div>

                {/* Large Property Activation Card */}
                <div style={{ background: '#ffffff', borderRadius: 11, padding: 20, border: '1px solid #E6E8EC', textAlign: 'center' }}>
                  <Sparkles size={32} style={{ color: '#FF5A0A', marginBottom: 8 }} />
                  <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 800, color: '#17191D' }}>Property Activation</h3>
                  <p style={{ margin: '0 0 16px', fontSize: 12, color: '#717784', maxWidth: 420, marginLeft: 'auto', marginRight: 'auto' }}>
                    Activate this property to make it available for monitoring and control. You can continue to modify the configuration after activation.
                  </p>

                  <button
                    type="button"
                    disabled={!readiness?.configurationReady || activatePropertyMutation.isPending}
                    onClick={() => activatePropertyMutation.mutate()}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      width: '100%',
                      maxWidth: 340,
                      padding: '12px 24px',
                      fontSize: 13,
                      fontWeight: 700,
                      color: '#ffffff',
                      background: readiness?.configurationReady ? '#FF5A0A' : '#99A0AE',
                      border: 'none',
                      borderRadius: 8,
                      cursor: readiness?.configurationReady ? 'pointer' : 'not-allowed',
                      boxShadow: readiness?.configurationReady ? '0 4px 14px rgba(255, 90, 10, 0.35)' : 'none',
                    }}
                  >
                    {activatePropertyMutation.isPending ? <RefreshCw className="dashboard-state__spinner" size={16} /> : '🚀 Activate Property'}
                  </button>

                  <div style={{ marginTop: 10, fontSize: 10, color: '#717784' }}>
                    🔒 Activation will set status to ACTIVE and notify the owner.
                  </div>
                </div>
              </div>

              {/* Right Column: Connectivity, Owner Summary & Overview Grid */}
              <aside style={{ display: 'grid', gap: 14, width: 330, alignContent: 'start' }}>
                {/* Controller Connectivity Card */}
                <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                  <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Controller Connectivity</h3>
                  <div style={{ display: 'grid', gap: 8 }}>
                    {controllers.map((ctrl: OnboardingControllerNode) => (
                      <div key={ctrl.id} style={{ background: '#F8F9FA', borderRadius: 6, padding: 8, fontSize: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                          <strong style={{ color: '#17191D' }}>{ctrl.name}</strong>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <span style={{ background: ctrl.controllerType === 'RASPBERRY_PI' ? '#DCFCE7' : '#DBEAFE', color: ctrl.controllerType === 'RASPBERRY_PI' ? '#15803D' : '#1D4ED8', padding: '1px 5px', borderRadius: 6, fontSize: 8, fontWeight: 700 }}>
                              {ctrl.controllerType}
                            </span>
                            <span style={{ background: '#FFF4ED', color: '#FF5A0A', padding: '1px 5px', borderRadius: 6, fontSize: 8, fontWeight: 700 }}>
                              OFFLINE
                            </span>
                          </div>
                        </div>
                        <div style={{ fontSize: 9, color: '#717784', fontFamily: 'monospace' }}>Key: {ctrl.controllerKey}</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', marginTop: 3 }}>
                          <span>Desired <strong style={{ color: '#17191D' }}>v{(ctrl as ExtendedControllerNode).configurationVersion || 1}</strong></span>
                          <span>Applied <strong style={{ color: '#17191D' }}>—</strong></span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#717784', fontSize: 9, marginTop: 2 }}>
                          <span>Last seen: Never</span>
                          <span style={{ color: '#FF5A0A', fontWeight: 700 }}>NOT READY</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={() => void navigate(`/admin/housings/${houseId}/onboarding/controllers`)} style={{ background: 'none', border: 'none', color: '#FF5A0A', fontSize: 10, fontWeight: 700, cursor: 'pointer', marginTop: 8, padding: 0 }}>
                    View all controller details →
                  </button>
                </div>

                {/* Owner & Access Summary Card */}
                <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                  <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Owner & Access Summary</h3>
                  <div style={{ fontSize: 11, display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#717784' }}>Owner</span>
                      <strong style={{ color: '#17191D' }}>{readiness?.property?.ownerName || 'Owner A'}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#717784' }}>Email</span>
                      <span style={{ color: '#17191D' }}>{readiness?.owner?.email || 'owner@casahost.test'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: '#717784' }}>Membership</span>
                      <span style={{ background: '#DCFCE7', color: '#15803D', padding: '1px 5px', borderRadius: 6, fontSize: 9, fontWeight: 700 }}>Active</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#717784' }}>PIN Code</span>
                      <strong style={{ color: '#20B15A' }}>Configured</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#717784' }}>Notifications</span>
                      <strong style={{ color: '#17191D' }}>Enabled</strong>
                    </div>
                  </div>
                  <button type="button" onClick={() => announce('Managing owner permissions...')} style={{ background: 'none', border: 'none', color: '#FF5A0A', fontSize: 10, fontWeight: 700, cursor: 'pointer', marginTop: 8, padding: 0 }}>
                    Manage access →
                  </button>
                </div>

                {/* Configuration Overview Tile Grid */}
                <div style={{ background: '#ffffff', borderRadius: 11, padding: 16, border: '1px solid #E6E8EC' }}>
                  <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Configuration Overview</h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                    <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: '#717784' }}>Rooms</div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#FF5A0A' }}>{rooms.length}</strong>
                      <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                    </div>
                    <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: '#717784' }}>Controllers</div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#0284C7' }}>{controllers.length}</strong>
                      <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                    </div>
                    <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: '#717784' }}>Devices</div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#0284C7' }}>{devices.length}</strong>
                      <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                    </div>
                    <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: '#717784' }}>Bindings</div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#20B15A' }}>{boundDevicesCount}/{devices.length}</strong>
                      <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                    </div>
                    <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: '#717784' }}>Capabilities</div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#20B15A' }}>{devices.length}/{devices.length}</strong>
                      <small style={{ fontSize: 8, color: '#717784' }}>valid</small>
                    </div>
                    <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: '#717784' }}>Sensors</div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#9333EA' }}>{sensorDevicesCount}</strong>
                      <small style={{ fontSize: 8, color: '#717784' }}>configured</small>
                    </div>
                  </div>
                </div>
              </aside>
            </div>

            {/* Bottom Activation Lifecycle Tracker */}
            <section style={{ background: '#ffffff', borderRadius: 11, padding: 18, border: '1px solid #E6E8EC' }}>
              <h3 style={{ margin: '0 0 14px', fontSize: 13, fontWeight: 700, color: '#17191D' }}>Activation Lifecycle</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10, alignItems: 'center' }}>
                <div style={{ background: '#FFF4ED', border: '1.5px solid #FF5A0A', borderRadius: 8, padding: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#FF5A0A', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>1</span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 11, color: '#FF5A0A' }}>Configured</strong>
                    <span style={{ fontSize: 9, color: '#717784' }}>All devices &amp; bindings set</span>
                  </div>
                </div>

                <div style={{ background: '#FFF4ED', border: '1px solid #FFCDB4', borderRadius: 8, padding: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#FF5A0A', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>2</span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 11, color: '#FF5A0A' }}>Activated</strong>
                    <span style={{ fontSize: 9, color: '#717784' }}>Property is now active</span>
                  </div>
                </div>

                <div style={{ background: '#F8F9FA', border: '1px solid #E6E8EC', borderRadius: 8, padding: 8, display: 'flex', alignItems: 'center', gap: 8, opacity: 0.6 }}>
                  <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#E6E8EC', color: '#717784', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>3</span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 11, color: '#17191D' }}>Controllers Online</strong>
                    <span style={{ fontSize: 9, color: '#717784' }}>Connect to HiveMQ</span>
                  </div>
                </div>

                <div style={{ background: '#F8F9FA', border: '1px solid #E6E8EC', borderRadius: 8, padding: 8, display: 'flex', alignItems: 'center', gap: 8, opacity: 0.6 }}>
                  <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#E6E8EC', color: '#717784', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>4</span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 11, color: '#17191D' }}>Config Synced</strong>
                    <span style={{ fontSize: 9, color: '#717784' }}>Acknowledge config</span>
                  </div>
                </div>

                <div style={{ background: '#F8F9FA', border: '1px solid #E6E8EC', borderRadius: 8, padding: 8, display: 'flex', alignItems: 'center', gap: 8, opacity: 0.6 }}>
                  <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#E6E8EC', color: '#717784', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>5</span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 11, color: '#17191D' }}>Operational</strong>
                    <span style={{ fontSize: 9, color: '#717784' }}>Fully operational</span>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 10, background: '#FFF4ED', border: '1px solid #FFCDB4', color: '#FF5A0A', borderRadius: 6, padding: '7px 10px', fontSize: 10 }}>
                ⓘ After activation, controllers need to connect to become operational.
              </div>
            </section>
          </div>
        )}
      </main>

      {/* 4. Footer */}
      <Footer className="property-onboarding-footer" />

      {/* MODALS FOR ADD/EDIT CONTROLLER, DEVICE & BINDING */}
      {controllerModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: 12, padding: 24, width: 420, border: '1px solid #E6E8EC', boxShadow: '0 10px 25px rgba(0,0,0,0.15)' }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700, color: '#17191D' }}>Add Controller Node</h3>
            <div style={{ display: 'grid', gap: 14, marginBottom: 20 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Controller Display Name</label>
                <input type="text" value={newCtrlName} onChange={(e) => setNewCtrlName(e.target.value)} placeholder="e.g. Bedroom Controller A1" style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Controller Type</label>
                <select value={newCtrlType} onChange={(e) => setNewCtrlType(e.target.value)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  <option value="RASPBERRY_PI">Raspberry Pi (Node-RED / Python)</option>
                  <option value="ESP32">ESP32 Microcontroller (Wokwi / C++)</option>
                  <option value="CASAHOST_BOX">CASAHOST Smart Box</option>
                  <option value="GATEWAY">Industrial Gateway</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Provisioning Mode</label>
                <select value={newCtrlProvisioningMode} onChange={(e) => { const mode = e.target.value as 'PHYSICAL' | 'SIMULATION'; setNewCtrlProvisioningMode(mode); if (mode === 'SIMULATION') setNewCtrlHardwareAssetId(null); }} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  <option value="SIMULATION">Simulation (no physical inventory)</option>
                  <option value="PHYSICAL">Physical hardware</option>
                </select>
              </div>
              {newCtrlProvisioningMode === 'PHYSICAL' && <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Available Hardware Asset</label>
                <select value={newCtrlHardwareAssetId || ''} onChange={(e) => setNewCtrlHardwareAssetId(e.target.value ? Number(e.target.value) : null)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  <option value="">Select compatible in-stock asset</option>
                  {availableHardwareAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.assetName} · {asset.hardwareUid}</option>)}
                </select>
                {availableHardwareAssets.length === 0 && <small style={{ display: 'block', marginTop: 4, color: '#B45309' }}>No compatible in-stock hardware is available. Add an asset in Devices → Inventory first.</small>}
              </div>}
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Coverage Room (Optional)</label>
                <select value={newCtrlRoomId || ''} onChange={(e) => setNewCtrlRoomId(e.target.value ? Number(e.target.value) : null)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  <option value="">-- Property Level (Unassigned) --</option>
                  {rooms.map((r: OnboardingRoom) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setControllerModalOpen(false)} style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 6, padding: '8px 14px', fontSize: 12 }}>Cancel</button>
              <button type="button" disabled={!newCtrlName.trim() || createControllerMutation.isPending || (newCtrlProvisioningMode === 'PHYSICAL' && !newCtrlHardwareAssetId)} onClick={() => createControllerMutation.mutate()} style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 12, fontWeight: 700 }}>Save Controller</button>
            </div>
          </div>
        </div>
      )}

      {deviceModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: 12, padding: 24, width: 440, border: '1px solid #E6E8EC', boxShadow: '0 10px 25px rgba(0,0,0,0.15)' }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700, color: '#17191D' }}>{editingDeviceId ? 'Edit Device' : 'Add Controllable Device'}</h3>
            <div style={{ display: 'grid', gap: 14, marginBottom: 20 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Device Display Name</label>
                <input type="text" value={devName} onChange={(e) => setDevName(e.target.value)} placeholder="e.g. Bedroom Light" style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Device Type</label>
                <select value={devType} onChange={(e) => setDevType(e.target.value)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  {Object.entries(DEVICE_TYPES_WITH_CAPABILITIES).map(([key, info]) => (
                    <option key={key} value={key}>{info.label} ({key})</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Assigned Room</label>
                <select value={devRoomId || ''} onChange={(e) => setDevRoomId(e.target.value ? Number(e.target.value) : null)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  <option value="">-- Select Room --</option>
                  {rooms.map((r: OnboardingRoom) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Assigned Controller Node</label>
                <select value={devCtrlId || ''} onChange={(e) => setDevCtrlId(e.target.value ? Number(e.target.value) : null)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  <option value="">-- Select Controller --</option>
                  {controllers.map((c: OnboardingControllerNode) => <option key={c.id} value={c.id}>{c.name} ({c.controllerType})</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setDeviceModalOpen(false)} style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 6, padding: '8px 14px', fontSize: 12 }}>Cancel</button>
              <button type="button" disabled={!devName.trim() || saveDeviceMutation.isPending} onClick={() => saveDeviceMutation.mutate()} style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 12, fontWeight: 700 }}>Save Device</button>
            </div>
          </div>
        </div>
      )}

      {bindingModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: 12, padding: 24, width: 440, border: '1px solid #E6E8EC', boxShadow: '0 10px 25px rgba(0,0,0,0.15)' }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700, color: '#17191D' }}>Configure Device Binding</h3>
            <div style={{ display: 'grid', gap: 14, marginBottom: 20 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Binding Type</label>
                <select value={bindingType} onChange={(e) => setBindingType(e.target.value)} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 13 }}>
                  {BINDING_TYPES.map((bt) => <option key={bt} value={bt}>{bt}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#717784', marginBottom: 4 }}>Binding Config (JSON)</label>
                <textarea value={bindingConfig} onChange={(e) => setBindingConfig(e.target.value)} rows={4} style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #E6E8EC', fontSize: 12, fontFamily: 'monospace' }} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setBindingModalOpen(false)} style={{ background: '#ffffff', border: '1px solid #E6E8EC', borderRadius: 6, padding: '8px 14px', fontSize: 12 }}>Cancel</button>
              <button type="button" disabled={saveBindingMutation.isPending} onClick={() => saveBindingMutation.mutate()} style={{ background: '#FF5A0A', color: '#ffffff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 12, fontWeight: 700 }}>Save Binding</button>
            </div>
          </div>
        </div>
      )}

      {provisioningModalOpen && provisioningCtrl && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: 12, padding: 24, width: 480, border: '1px solid #E6E8EC', boxShadow: '0 10px 25px rgba(0,0,0,0.15)' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700, color: '#17191D' }}>Controller Provisioning Identity</h3>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: '#717784' }}>Use these parameters to configure simulator controllers (Wokwi / Node-RED).</p>
            <div style={{ background: '#F8F9FA', borderRadius: 8, padding: 14, fontSize: 12, display: 'grid', gap: 10, fontFamily: 'monospace', marginBottom: 20 }}>
              <div><strong style={{ color: '#717784' }}>Controller Key:</strong> <span style={{ color: '#FF5A0A', fontWeight: 700 }}>{provisioningCtrl.controllerKey}</span></div>
              <div><strong style={{ color: '#717784' }}>Config Topic:</strong> <span>casahost/v1/controllers/{provisioningCtrl.controllerKey}/config</span></div>
              <div><strong style={{ color: '#717784' }}>State Topic:</strong> <span>casahost/v1/controllers/{provisioningCtrl.controllerKey}/state</span></div>
              <div><strong style={{ color: '#717784' }}>ACK Topic:</strong> <span>casahost/v1/controllers/{provisioningCtrl.controllerKey}/ack</span></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setProvisioningModalOpen(false)} style={{ background: '#17191D', color: '#ffffff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 12, fontWeight: 600 }}>Close</button>
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, background: '#17191D', color: '#ffffff', padding: '12px 20px', borderRadius: 8, fontSize: 12, fontWeight: 600, boxShadow: '0 4px 12px rgba(0,0,0,0.2)', zIndex: 1100 }}>
          {toastMessage}
        </div>
      )}
    </div>
  );
}
