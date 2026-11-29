/* eslint-disable @typescript-eslint/require-await -- async mock methods preserve repository/API contract parity. */
import type { DeviceCommandCode, OwnerPolicyRule, PermissionScope } from '../../types/domain';
import { RepositoryError, type OwnerAccessAudit, type OwnerAccessCommand, type OwnerAccessDevice, type OwnerAccessMembership, type OwnerAccessRoom, type OwnerDeviceAccessRepository, type OwnerDeviceAccessSnapshot, type SaveOwnerDeviceAccessInput } from '../interfaces';

const scope = (value: Record<string, unknown>) => value as PermissionScope;
const keyFor = (userId: string, houseId: string) => `${userId}::${houseId}`;
const scopeKey = (value: PermissionScope) => value.kind === 'PROPERTY' ? `PROPERTY:${value.houseId}` : value.kind === 'ROOM' ? `ROOM:${value.houseId}:${value.roomId}` : value.kind === 'DEVICE' ? `DEVICE:${value.houseId}:${value.deviceInstanceId}` : `CAPABILITY:${value.houseId}:${value.deviceInstanceId}:${value.capabilityId}:${value.command}`;
const command = (capabilityId: string, code: DeviceCommandCode, label: string, risk: OwnerAccessCommand['risk'] = 'STANDARD', systemLocked = false): OwnerAccessCommand => ({ capabilityId, code, label, risk, ...(systemLocked ? { systemLocked: true, systemReason: `Restricted by CASAHOST system safety. Evaluated rule ID: system-safety:${code}.` } : {}) });
const safety = (capabilityId: string, code: DeviceCommandCode, label: string) => command(capabilityId, code, label, 'ADMINISTRATIVE', true);

const oceanicDevices: readonly OwnerAccessDevice[] = [
  { instanceId: 'device-light-salon-001', displayName: 'Grand Salon Ceiling Lights', modelName: 'Ceiling Light Controller', modelCode: 'CH-LC210', category: 'LIGHTING', roomId: 'room-oceanic-grand-salon', roomName: 'Grand Salon', serialNumber: 'LC-2026-0142', runtimeStatus: 'ONLINE', lastSeen: '1 min ago', commands: [command('cap-light-control','TURN_ON','Turn on'), command('cap-light-control','TURN_OFF','Turn off'), command('cap-light-level','SET_BRIGHTNESS','Set brightness')] },
  { instanceId: 'device-ac-ms-001', displayName: 'Master Suite Climate', modelName: 'AC Controller', modelCode: 'CH-AC300', category: 'CLIMATE', roomId: 'room-oceanic-master-suite', roomName: 'Master Suite', serialNumber: 'AC-0001', runtimeStatus: 'ONLINE', lastSeen: 'Now', commands: [command('cap-ac-power','TURN_ON','Turn on'), command('cap-ac-power','TURN_OFF','Turn off'), command('cap-ac-temp','SET_TEMPERATURE','Set temperature'), command('cap-ac-mode','SET_MODE','Set mode'), command('cap-ac-fan','SET_FAN_SPEED','Set fan speed')] },
  { instanceId: 'device-lock-entrance-001', displayName: 'Main Entrance Lock', modelName: 'Smart Door Lock', modelCode: 'CH-SL500', category: 'SECURITY', roomId: 'room-oceanic-entrance', roomName: 'Entrance', serialNumber: 'SL-2026-0088', runtimeStatus: 'ONLINE', lastSeen: '2 min ago', commands: [command('cap-lock','LOCK','Lock','SENSITIVE'), command('cap-lock','UNLOCK','Unlock','SENSITIVE'), safety('cap-lock-admin','CONFIGURE_SECURITY','Configure security'), safety('cap-lock-admin','UPDATE_FIRMWARE','Update lock firmware')] },
  { instanceId: 'device-motion-salon-001', displayName: 'Grand Salon Presence', modelName: 'Presence Sensor', modelCode: 'CH-PS120', category: 'SENSORS', roomId: 'room-oceanic-grand-salon', roomName: 'Grand Salon', serialNumber: 'PS-2026-0317', runtimeStatus: 'ONLINE', lastSeen: 'Now', commands: [command('cap-presence-state','READ_STATE','Read occupancy','READ_ONLY'), command('cap-presence-events','READ_EVENTS','Read detection events','READ_ONLY')] },
  { instanceId: 'device-gateway-oceanic-001', displayName: 'Villa Oceanic Gateway', modelName: 'Edge Gateway', modelCode: 'CH-GW900', category: 'GATEWAY', roomId: 'room-oceanic-utility', roomName: 'Utility Room', serialNumber: 'GW-2026-0007', runtimeStatus: 'ONLINE', lastSeen: 'Now', commands: [command('cap-gateway-status','VIEW_STATUS','View gateway status','READ_ONLY'), safety('cap-gateway-admin','RESTART_GATEWAY','Restart gateway'), safety('cap-gateway-admin','CONFIGURE_DEVICE','Configure devices'), safety('cap-gateway-admin','UPDATE_FIRMWARE','Update firmware')] },
  { instanceId: 'device-smoke-kitchen-001', displayName: 'Kitchen Smoke Detection', modelName: 'Smoke Detector', modelCode: 'CH-SD110', category: 'SAFETY', roomId: 'room-oceanic-kitchen', roomName: 'Kitchen', serialNumber: 'SD-2026-0210', runtimeStatus: 'ONLINE', lastSeen: '3 min ago', commands: [command('cap-smoke-state','READ_STATE','Read alarm status','READ_ONLY'), command('cap-smoke-events','READ_EVENTS','Read detection history','READ_ONLY'), safety('cap-smoke-admin','DISABLE_DETECTION','Disable detection')] },
];

const noorDevices: readonly OwnerAccessDevice[] = [
  { instanceId: 'device-light-noor-suite-001', displayName: 'Noor Master Suite Lights', modelName: 'Ceiling Light Controller', modelCode: 'CH-LC210', category: 'LIGHTING', roomId: 'room-noor-master-suite', roomName: 'Master Suite', serialNumber: 'LC-NOOR-0031', runtimeStatus: 'ONLINE', lastSeen: 'Now', commands: [command('cap-light-control','TURN_ON','Turn on'), command('cap-light-control','TURN_OFF','Turn off'), command('cap-light-level','SET_BRIGHTNESS','Set brightness')] },
];

const azureDevices: readonly OwnerAccessDevice[] = [
  { instanceId: 'instance-room-master-suite-2', displayName: 'Master Suite AC Controller', modelName: 'Climate Bridge 300', modelCode: 'CH-AC300', category: 'CLIMATE', roomId: 'room-master-suite', roomName: 'Master Suite', serialNumber: 'AC300-0102', runtimeStatus: 'ONLINE', lastSeen: 'Now', commands: [command('cap-ac-temp','SET_TEMPERATURE','Set temperature'), command('cap-ac-mode','SET_MODE','Set mode')] },
];

type WorkspaceSeed = {
  readonly user: OwnerDeviceAccessSnapshot['user'];
  readonly membership: OwnerAccessMembership;
  readonly rooms: readonly OwnerAccessRoom[];
  readonly devices: readonly OwnerAccessDevice[];
  readonly rules: readonly OwnerPolicyRule[];
  readonly revision: number;
  readonly audits: readonly OwnerAccessAudit[];
  readonly planDefault: 'ALLOW' | 'DENY';
  readonly roleDefault: 'ALLOW' | 'DENY';
};

type WorkspaceState = Omit<WorkspaceSeed, 'rules' | 'revision' | 'audits'> & { rules: OwnerPolicyRule[]; revision: number; audits: OwnerAccessAudit[] };

const yBenkirane = { id: 'user-youssef-benkirane', name: 'Youssef Benkirane', email: 'y.benkirane@example.com', avatarAssetId: 'avatar.owner.youssef' } as const;
const kBennani = { id: 'user-karim-bennani', name: 'Karim Bennani', email: 'karim.bennani@example.com', avatarAssetId: 'avatar.owner.karim' } as const;
const oceanicMembership = { houseId: 'house-villa-oceanic', houseName: 'Villa Oceanic', city: 'Casablanca, Morocco', role: 'OWNER' as const, active: true };
const noorMembership = { houseId: 'house-villa-noor', houseName: 'Villa Noor', city: 'Marrakech, Morocco', role: 'CO_OWNER' as const, active: true };
const azureMembership = { houseId: 'azure', houseName: 'Villa Azure', city: 'Tangier, Morocco', role: 'OWNER' as const, active: true };

const seeds: readonly WorkspaceSeed[] = [
  {
    user: yBenkirane, membership: oceanicMembership,
    rooms: [{ id: 'room-oceanic-master-suite', name: 'Master Suite', floor: 'Floor 2' }, { id: 'room-oceanic-grand-salon', name: 'Grand Salon', floor: 'Floor 2' }, { id: 'room-oceanic-entrance', name: 'Entrance', floor: 'Ground floor' }, { id: 'room-oceanic-kitchen', name: 'Kitchen', floor: 'Floor 1' }, { id: 'room-oceanic-utility', name: 'Utility Room', floor: 'Floor 1' }],
    devices: oceanicDevices,
    rules: [{ id: 'rule-property-oceanic', scope: scope({ kind: 'PROPERTY', houseId: 'house-villa-oceanic' }), decision: 'INHERIT' }, { id: 'rule-room-entrance', scope: scope({ kind: 'ROOM', houseId: 'house-villa-oceanic', roomId: 'room-oceanic-entrance' }), decision: 'DENY' }, { id: 'rule-lock-lock', scope: scope({ kind: 'CAPABILITY', houseId: 'house-villa-oceanic', deviceInstanceId: 'device-lock-entrance-001', capabilityId: 'cap-lock', command: 'LOCK' }), decision: 'ALLOW' }, { id: 'rule-lock-unlock', scope: scope({ kind: 'CAPABILITY', houseId: 'house-villa-oceanic', deviceInstanceId: 'device-lock-entrance-001', capabilityId: 'cap-lock', command: 'UNLOCK' }), decision: 'ALLOW' }],
    revision: 7, planDefault: 'DENY', roleDefault: 'ALLOW',
    audits: [{ id: 'audit-oceanic-1', actorName: 'CASAHOST Administrator', targetUserName: yBenkirane.name, houseName: oceanicMembership.houseName, target: 'Entrance · room policy', oldDecision: 'INHERIT', newDecision: 'DENY', timestamp: '12 Aug 2026, 10:42', reason: 'Protect entrance access by default' }],
  },
  {
    user: yBenkirane, membership: noorMembership,
    rooms: [{ id: 'room-noor-master-suite', name: 'Master Suite', floor: 'Floor 1' }], devices: noorDevices,
    rules: [{ id: 'rule-property-noor', scope: scope({ kind: 'PROPERTY', houseId: 'house-villa-noor' }), decision: 'INHERIT' }],
    revision: 3, planDefault: 'DENY', roleDefault: 'ALLOW', audits: [],
  },
  {
    user: kBennani, membership: azureMembership,
    rooms: [{ id: 'room-master-suite', name: 'Master Suite', floor: 'Floor 2' }], devices: azureDevices,
    rules: [{ id: 'rule-property-azure', scope: scope({ kind: 'PROPERTY', houseId: 'azure' }), decision: 'INHERIT' }],
    revision: 5, planDefault: 'DENY', roleDefault: 'ALLOW', audits: [],
  },
];

const targetFor = (ruleScope: PermissionScope, state: WorkspaceState) => {
  if (ruleScope.kind === 'PROPERTY') return `${state.membership.houseName} · property policy`;
  if (ruleScope.kind === 'ROOM') return `${state.rooms.find((room) => room.id === ruleScope.roomId)?.name ?? ruleScope.roomId} · room policy`;
  const device = state.devices.find((item) => item.instanceId === ruleScope.deviceInstanceId);
  return ruleScope.kind === 'DEVICE' ? `${device?.displayName ?? ruleScope.deviceInstanceId} · device policy` : `${device?.displayName ?? ruleScope.deviceInstanceId} · ${ruleScope.command}`;
};

function validateRules(state: WorkspaceState, rules: readonly OwnerPolicyRule[]) {
  const ids = new Set<string>(); const scopes = new Set<string>();
  for (const rule of rules) {
    const policyScope = rule.scope;
    if (ids.has(rule.id)) throw new RepositoryError('VALIDATION', `Duplicate policy rule ID ${rule.id}.`);
    ids.add(rule.id);
    const ruleScopeKey = scopeKey(policyScope);
    if (scopes.has(ruleScopeKey)) throw new RepositoryError('VALIDATION', `Duplicate policy scope ${ruleScopeKey}.`);
    scopes.add(ruleScopeKey);
    if (policyScope.houseId !== state.membership.houseId) throw new RepositoryError('VALIDATION', 'Policy scope belongs to another property membership.');
    if (policyScope.kind === 'PROPERTY') continue;
    if (policyScope.kind === 'ROOM') {
      if (!state.rooms.some((room) => room.id === policyScope.roomId)) throw new RepositoryError('VALIDATION', 'Policy room does not belong to this property.');
      continue;
    }
    const device = state.devices.find((item) => item.instanceId === policyScope.deviceInstanceId);
    if (!device) throw new RepositoryError('VALIDATION', 'Policy device does not belong to this property.');
    if (policyScope.kind === 'CAPABILITY') {
      const supported = device.commands.find((item) => item.capabilityId === policyScope.capabilityId && item.code === policyScope.command);
      if (!supported) throw new RepositoryError('VALIDATION', 'Policy command is not supported by this property device.');
      if (supported.systemLocked) throw new RepositoryError('VALIDATION', 'System-safety commands cannot be overridden.');
    }
  }
}

export function createMockOwnerDeviceAccessStore(): OwnerDeviceAccessRepository {
  const states = new Map<string, WorkspaceState>(seeds.map((seed) => [keyFor(seed.user.id, seed.membership.houseId), { ...structuredClone(seed), rules: structuredClone([...seed.rules]), revision: seed.revision, audits: structuredClone([...seed.audits]) }]));
  const membershipsFor = (userId: string) => [...states.values()].filter((state) => state.user.id === userId && state.membership.active).map((state) => state.membership);
  const getState = (userId: string, houseId?: string) => {
    const memberships = membershipsFor(userId);
    if (!memberships.length) throw new RepositoryError('NOT_FOUND', 'Owner access user was not found.');
    const selectedHouseId = houseId ?? memberships[0]!.houseId;
    const state = states.get(keyFor(userId, selectedHouseId));
    if (!state?.membership.active) throw new RepositoryError('VALIDATION', 'This user has no active membership for the requested property.');
    return state;
  };
  const snapshot = (userId: string, houseId?: string): OwnerDeviceAccessSnapshot => {
    const state = getState(userId, houseId);
    return structuredClone({ user: state.user, memberships: membershipsFor(userId), property: state.membership, rooms: state.rooms, devices: state.devices, rules: state.rules, revision: state.revision, planDefault: state.planDefault, roleDefault: state.roleDefault, audits: state.audits });
  };
  return {
    getWorkspace: async (userId, houseId) => snapshot(userId, houseId),
    savePolicy: async (userId: string, houseId: string, input: SaveOwnerDeviceAccessInput) => {
      const state = getState(userId, houseId);
      if (input.expectedRevision !== state.revision) throw new RepositoryError('CONFLICT', `Policy revision ${input.expectedRevision} is stale. Refresh and review revision ${state.revision}.`);
      validateRules(state, input.rules);
      const beforeRules = structuredClone(state.rules); const before = new Map(beforeRules.map((rule) => [rule.id, rule.decision])); const incoming = new Map(input.rules.map((rule) => [rule.id, rule]));
      const changes = [...input.rules.filter((rule) => before.get(rule.id) !== rule.decision), ...beforeRules.filter((rule) => !incoming.has(rule.id)).map((rule) => ({ ...rule, decision: 'INHERIT' as const }))];
      state.rules = structuredClone([...input.rules]); state.revision += 1;
      const timestamp = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      const newAudits = changes.map((rule, index): OwnerAccessAudit => ({ id: `audit-${state.membership.houseId}-${state.revision}-${index}`, actorName: input.actorName, targetUserName: state.user.name, houseName: state.membership.houseName, target: targetFor(rule.scope, state), oldDecision: before.get(rule.id) ?? 'INHERIT', newDecision: rule.decision, timestamp, ...(input.reason ? { reason: input.reason } : {}) }));
      state.audits = [...newAudits, ...state.audits].slice(0, 24);
      return snapshot(userId, houseId);
    },
  };
}
