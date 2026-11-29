import { describe, expect, it } from 'vitest';
import {
  evaluateOwnerDeviceAccess,
  evaluateOwnerPropertyAccess,
  resolveOwnerDevicePermission,
  type OwnerPolicyRule,
  type PermissionResolutionInput,
  type PermissionScope,
} from '.';

const scope = (value: Record<string, unknown>) => value as PermissionScope;

const baseInput: PermissionResolutionInput = {
  userIsPropertyMember: true,
  userTenantId: 'tenant-casahost-global-01',
  propertyTenantId: 'tenant-casahost-global-01',
  roomInScope: true,
  isDeviceInstalled: true,
  isDeviceHidden: false,
  isReadOnlyDevice: false,
  houseId: 'house-villa-oceanic',
  roomId: 'room-oceanic-entrance',
  deviceInstanceId: 'device-lock-entrance-001',
  capabilityId: 'cap-lock',
  command: 'LOCK',
  supportedCommands: ['LOCK', 'UNLOCK'],
  safetyDeniedCommands: [],
  rules: [],
  planDefault: 'ALLOW',
  roleDefault: 'ALLOW',
};

describe('Unified Authorization Evaluation Architecture (Phase 16)', () => {
  describe('1. Tenant Isolation Boundaries', () => {
    it('allows valid evaluation when user and property share the same tenant', () => {
      const result = resolveOwnerDevicePermission(baseInput);
      expect(result.decision).toBe('ALLOW');
      expect(result.reasonCode).toBe('VALID_AUTHORIZATION');
      expect(result.diagnosticTrace?.find((t) => t.stepName === 'Tenant Isolation')?.passed).toBe(true);
    });

    it('strictly denies cross-tenant access with CROSS_TENANT reason code', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        userTenantId: 'tenant-external-02',
        propertyTenantId: 'tenant-casahost-global-01',
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('CROSS_TENANT');
      expect(result.source).toBe('PROPERTY_MEMBERSHIP');
      expect(result.canView).toBe(false);
      expect(result.canControl).toBe(false);
      expect(result.diagnosticTrace?.find((t) => t.stepName === 'Tenant Isolation')?.passed).toBe(false);
    });

    it('strictly denies cross-tenant access even when an explicit ALLOW rule exists', () => {
      const explicitAllowRule: OwnerPolicyRule = {
        id: 'rule-illegal-cross-tenant-grant',
        scope: scope({
          kind: 'CAPABILITY',
          houseId: 'house-villa-oceanic',
          deviceInstanceId: 'device-lock-entrance-001',
          capabilityId: 'cap-lock',
          command: 'LOCK',
        }),
        decision: 'ALLOW',
      };

      const result = resolveOwnerDevicePermission({
        ...baseInput,
        isCrossTenant: true,
        rules: [explicitAllowRule],
      });

      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('CROSS_TENANT');
    });
  });

  describe('2. Property Membership Validation', () => {
    it('denies user without property membership with NO_PROPERTY_MEMBERSHIP', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        userIsPropertyMember: false,
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('NO_PROPERTY_MEMBERSHIP');
      expect(result.source).toBe('PROPERTY_MEMBERSHIP');
      expect(result.canView).toBe(false);
      expect(result.canControl).toBe(false);
    });
  });

  describe('3. Room and Physical Boundary Scope', () => {
    it('allows access when room is in scope', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        roomInScope: true,
      });
      expect(result.decision).toBe('ALLOW');
      expect(result.diagnosticTrace?.find((t) => t.stepName === 'Room Scope')?.passed).toBe(true);
    });

    it('denies access when room is out of scope with ROOM_OUT_OF_SCOPE', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        roomInScope: false,
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('ROOM_OUT_OF_SCOPE');
      expect(result.source).toBe('ROOM_POLICY');
      expect(result.canView).toBe(false);
    });
  });

  describe('4. Device Installation and Visibility', () => {
    it('denies unallocated or uninstalled hardware with DEVICE_NOT_INSTALLED', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        isDeviceInstalled: false,
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('DEVICE_NOT_INSTALLED');
      expect(result.source).toBe('DEVICE_POLICY');
      expect(result.canView).toBe(false);
    });

    it('denies hidden/decommissioned hardware with DEVICE_HIDDEN', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        isDeviceHidden: true,
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('DEVICE_HIDDEN');
      expect(result.source).toBe('DEVICE_POLICY');
      expect(result.canView).toBe(false);
    });
  });

  describe('5. Device Model Capabilities Matrix', () => {
    it('evaluates compatible AC commands (TURN_ON, TURN_OFF, SET_TEMPERATURE, SET_MODE)', () => {
      const acBase: PermissionResolutionInput = {
        ...baseInput,
        deviceInstanceId: 'device-ac-001',
        capabilityId: 'cap-ac-climate',
        command: 'SET_TEMPERATURE',
        supportedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE'] as const,
      };
      const result = resolveOwnerDevicePermission(acBase);
      expect(result.decision).toBe('ALLOW');
      expect(result.source).toBe('ROLE_BASELINE');
    });

    it('evaluates compatible Lighting commands (TURN_ON, TURN_OFF, SET_BRIGHTNESS)', () => {
      const lightBase: PermissionResolutionInput = {
        ...baseInput,
        deviceInstanceId: 'device-light-001',
        capabilityId: 'cap-lighting',
        command: 'SET_BRIGHTNESS',
        supportedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'] as const,
      };
      const result = resolveOwnerDevicePermission(lightBase);
      expect(result.decision).toBe('ALLOW');
    });

    it('evaluates compatible Curtain commands (OPEN, CLOSE, STOP, SET_POSITION)', () => {
      const curtainBase: PermissionResolutionInput = {
        ...baseInput,
        deviceInstanceId: 'device-curtains-001',
        capabilityId: 'cap-curtains',
        command: 'SET_POSITION',
        supportedCommands: ['OPEN', 'CLOSE', 'STOP', 'SET_POSITION'] as const,
      };
      const result = resolveOwnerDevicePermission(curtainBase);
      expect(result.decision).toBe('ALLOW');
    });

    it('denies unsupported command on AC Controller (e.g. UNLOCK) with UNSUPPORTED_CAPABILITY', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-ac-001',
        capabilityId: 'cap-ac',
        command: 'UNLOCK',
        supportedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE'] as const,
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('DEVICE_CAPABILITY');
      expect(result.reasonCode).toBe('UNSUPPORTED_CAPABILITY');
      expect(result.reason).toContain('Installed device model does not support UNLOCK');
    });

    it('denies unsupported command even if an explicit rule mistakenly allows it', () => {
      const illegalRule: OwnerPolicyRule = {
        id: 'rule-ac-unlock',
        scope: scope({
          kind: 'CAPABILITY',
          houseId: 'house-villa-oceanic',
          deviceInstanceId: 'device-ac-001',
          capabilityId: 'cap-ac',
          command: 'UNLOCK',
        }),
        decision: 'ALLOW',
      };
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-ac-001',
        capabilityId: 'cap-ac',
        command: 'UNLOCK',
        supportedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE'],
        rules: [illegalRule],
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('UNSUPPORTED_CAPABILITY');
    });
  });

  describe('6. Sensitive Owner Commands (UNLOCK / DISARM / LOCK / ARM)', () => {
    it('allows UNLOCK on compatible Smart Lock when explicitly allowed', () => {
      const unlockRule: OwnerPolicyRule = {
        id: 'rule-lock-unlock-allow',
        scope: scope({
          kind: 'CAPABILITY',
          houseId: 'house-villa-oceanic',
          deviceInstanceId: 'device-lock-entrance-001',
          capabilityId: 'cap-lock',
          command: 'UNLOCK',
        }),
        decision: 'ALLOW',
      };
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        command: 'UNLOCK',
        rules: [unlockRule],
      });
      expect(result.decision).toBe('ALLOW');
      expect(result.reasonCode).toBe('VALID_AUTHORIZATION');
      expect(result.source).toBe('CAPABILITY_POLICY');
      expect(result.canControl).toBe(true);
    });

    it('denies UNLOCK on compatible Smart Lock when explicitly denied', () => {
      const unlockRule: OwnerPolicyRule = {
        id: 'rule-lock-unlock-deny',
        scope: scope({
          kind: 'CAPABILITY',
          houseId: 'house-villa-oceanic',
          deviceInstanceId: 'device-lock-entrance-001',
          capabilityId: 'cap-lock',
          command: 'UNLOCK',
        }),
        decision: 'DENY',
      };
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        command: 'UNLOCK',
        rules: [unlockRule],
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('EXPLICIT_DENY');
      expect(result.source).toBe('CAPABILITY_POLICY');
      expect(result.canControl).toBe(false);
    });

    it('allows DISARM on compatible Alarm when explicitly allowed', () => {
      const alarmDisarmRule: OwnerPolicyRule = {
        id: 'rule-alarm-disarm-allow',
        scope: scope({
          kind: 'CAPABILITY',
          houseId: 'house-villa-oceanic',
          deviceInstanceId: 'device-alarm-001',
          capabilityId: 'cap-alarm',
          command: 'DISARM',
        }),
        decision: 'ALLOW',
      };
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-alarm-001',
        capabilityId: 'cap-alarm',
        command: 'DISARM',
        supportedCommands: ['ARM', 'DISARM'],
        rules: [alarmDisarmRule],
      });
      expect(result.decision).toBe('ALLOW');
      expect(result.reasonCode).toBe('VALID_AUTHORIZATION');
    });

    it('denies DISARM on compatible Alarm when explicitly denied', () => {
      const alarmDisarmRule: OwnerPolicyRule = {
        id: 'rule-alarm-disarm-deny',
        scope: scope({
          kind: 'CAPABILITY',
          houseId: 'house-villa-oceanic',
          deviceInstanceId: 'device-alarm-001',
          capabilityId: 'cap-alarm',
          command: 'DISARM',
        }),
        decision: 'DENY',
      };
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-alarm-001',
        capabilityId: 'cap-alarm',
        command: 'DISARM',
        supportedCommands: ['ARM', 'DISARM'],
        rules: [alarmDisarmRule],
      });
      expect(result.decision).toBe('DENY');
      expect(result.reasonCode).toBe('EXPLICIT_DENY');
    });
  });

  describe('7. Administrative Infrastructure Restrictions', () => {
    it('restricts UPDATE_FIRMWARE for ordinary owners under system safety', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-gateway-001',
        capabilityId: 'cap-gateway-admin',
        command: 'UPDATE_FIRMWARE',
        supportedCommands: ['VIEW_STATUS', 'UPDATE_FIRMWARE', 'RESTART_GATEWAY'],
        safetyDeniedCommands: ['UPDATE_FIRMWARE', 'RESTART_GATEWAY'],
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('SYSTEM_SAFETY');
      expect(result.reasonCode).toBe('ADMINISTRATIVE_RESTRICTION');
    });

    it('restricts PAIR_DEVICE for ordinary owners under system safety', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-gateway-001',
        capabilityId: 'cap-gateway-admin',
        command: 'PAIR_DEVICE',
        supportedCommands: ['VIEW_STATUS', 'PAIR_DEVICE'],
        safetyDeniedCommands: ['PAIR_DEVICE'],
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('SYSTEM_SAFETY');
      expect(result.reasonCode).toBe('ADMINISTRATIVE_RESTRICTION');
    });

    it('restricts RESTART_GATEWAY for ordinary owners under system safety', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-gateway-001',
        capabilityId: 'cap-gateway-admin',
        command: 'RESTART_GATEWAY',
        supportedCommands: ['VIEW_STATUS', 'RESTART_GATEWAY'],
        safetyDeniedCommands: ['RESTART_GATEWAY'],
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('SYSTEM_SAFETY');
      expect(result.reasonCode).toBe('ADMINISTRATIVE_RESTRICTION');
    });
  });

  describe('8. Read-Only Sensor Protection', () => {
    it('permits READ_STATE and READ_EVENTS on temperature/motion sensor', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-temp-001',
        capabilityId: 'cap-temp-read',
        command: 'READ_STATE',
        supportedCommands: ['READ_STATE', 'READ_EVENTS'],
        isReadOnlyDevice: true,
      });
      expect(result.decision).toBe('ALLOW');
      expect(result.canView).toBe(true);
    });

    it('denies actuator control command on read-only sensor with VIEW_ONLY', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        deviceInstanceId: 'device-temp-001',
        capabilityId: 'cap-temp-read',
        command: 'TURN_ON',
        supportedCommands: ['READ_STATE', 'READ_EVENTS', 'TURN_ON'],
        isReadOnlyDevice: true,
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('DEVICE_CAPABILITY');
      expect(result.reasonCode).toBe('VIEW_ONLY');
    });
  });

  describe('9. Temporary Restrictions', () => {
    it('denies access with TEMPORARY_RESTRICTION when temporary freeze is active', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        temporaryRestriction: {
          active: true,
          reason: 'Maintenance freeze active during hardware calibration.',
        },
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('TEMPORARY_POLICY');
      expect(result.reasonCode).toBe('TEMPORARY_RESTRICTION');
      expect(result.reason).toContain('Maintenance freeze active');
    });
  });

  describe('10. Explicit Policy Cascade Precedence', () => {
    it('evaluates CAPABILITY > DEVICE > ROOM > PROPERTY precedence', () => {
      const rules: OwnerPolicyRule[] = [
        { id: 'rule-prop', scope: scope({ kind: 'PROPERTY', houseId: 'house-villa-oceanic' }), decision: 'ALLOW' },
        { id: 'rule-room', scope: scope({ kind: 'ROOM', houseId: 'house-villa-oceanic', roomId: 'room-oceanic-entrance' }), decision: 'DENY' },
        { id: 'rule-device', scope: scope({ kind: 'DEVICE', houseId: 'house-villa-oceanic', deviceInstanceId: 'device-lock-entrance-001' }), decision: 'ALLOW' },
        { id: 'rule-cap', scope: scope({ kind: 'CAPABILITY', houseId: 'house-villa-oceanic', deviceInstanceId: 'device-lock-entrance-001', capabilityId: 'cap-lock', command: 'LOCK' }), decision: 'DENY' },
      ];

      // Capability rule takes top priority
      const capResult = resolveOwnerDevicePermission({ ...baseInput, rules });
      expect(capResult.decision).toBe('DENY');
      expect(capResult.source).toBe('CAPABILITY_POLICY');

      // Device rule takes priority when capability is INHERIT
      const devRules = rules.map((r) => r.id === 'rule-cap' ? { ...r, decision: 'INHERIT' as const } : r);
      const devResult = resolveOwnerDevicePermission({ ...baseInput, rules: devRules });
      expect(devResult.decision).toBe('ALLOW');
      expect(devResult.source).toBe('DEVICE_POLICY');

      // Room rule takes priority when device is INHERIT
      const roomRules = devRules.map((r) => r.id === 'rule-device' ? { ...r, decision: 'INHERIT' as const } : r);
      const roomResult = resolveOwnerDevicePermission({ ...baseInput, rules: roomRules });
      expect(roomResult.decision).toBe('DENY');
      expect(roomResult.source).toBe('ROOM_POLICY');

      // Property rule applies when room is INHERIT
      const propRules = roomRules.map((r) => r.id === 'rule-room' ? { ...r, decision: 'INHERIT' as const } : r);
      const propResult = resolveOwnerDevicePermission({ ...baseInput, rules: propRules });
      expect(propResult.decision).toBe('ALLOW');
      expect(propResult.source).toBe('PROPERTY_POLICY');
    });
  });

  describe('11. Owner Experience Preview & Active Devices Consistency', () => {
    const mockPropertyDevices = [
      {
        instanceId: 'device-light-001',
        displayName: 'Ceiling Lights',
        modelName: 'Light Bridge 200',
        category: 'LIGHTING',
        roomId: 'room-salon',
        roomName: 'Grand Salon',
        commands: [
          { capabilityId: 'cap-light', code: 'TURN_ON' as const, label: 'Turn On', risk: 'STANDARD' as const },
          { capabilityId: 'cap-light', code: 'TURN_OFF' as const, label: 'Turn Off', risk: 'STANDARD' as const },
        ],
        isInstalled: true,
        isOnline: true,
      },
      {
        instanceId: 'device-lock-001',
        displayName: 'Entrance Lock',
        modelName: 'Smart Lock Pro',
        category: 'SECURITY',
        roomId: 'room-entrance',
        roomName: 'Entrance',
        commands: [
          { capabilityId: 'cap-lock', code: 'LOCK' as const, label: 'Lock', risk: 'SENSITIVE' as const },
          { capabilityId: 'cap-lock', code: 'UNLOCK' as const, label: 'Unlock', risk: 'SENSITIVE' as const },
          { capabilityId: 'cap-lock-admin', code: 'UPDATE_FIRMWARE' as const, label: 'Update Firmware', risk: 'ADMINISTRATIVE' as const, systemLocked: true },
        ],
        isInstalled: true,
        isOnline: true,
      },
      {
        instanceId: 'device-temp-001',
        displayName: 'Temp Sensor',
        modelName: 'Sensor TS10',
        category: 'SENSORS',
        roomId: 'room-salon',
        roomName: 'Grand Salon',
        commands: [
          { capabilityId: 'cap-temp', code: 'READ_STATE' as const, label: 'Read Temp', risk: 'READ_ONLY' as const },
        ],
        isInstalled: true,
        isOnline: true,
      },
    ];

    it('computes identical device summary for Owner Experience Preview', () => {
      const summary = evaluateOwnerDeviceAccess(mockPropertyDevices[1]!, {
        houseId: 'house-villa-oceanic',
        userIsPropertyMember: true,
        rules: [
          {
            id: 'rule-unlock',
            scope: scope({
              kind: 'CAPABILITY',
              houseId: 'house-villa-oceanic',
              deviceInstanceId: 'device-lock-001',
              capabilityId: 'cap-lock',
              command: 'UNLOCK',
            }),
            decision: 'ALLOW',
          },
        ],
        planDefault: 'ALLOW',
        roleDefault: 'ALLOW',
      });

      expect(summary.canView).toBe(true);
      expect(summary.canControl).toBe(true);
      expect(summary.allowedCommands).toEqual(['LOCK', 'UNLOCK']);
      expect(summary.deniedCommands).toEqual(['UPDATE_FIRMWARE']);
    });

    it('computes truthful Active Devices count matching the business definition', () => {
      const propSummary = evaluateOwnerPropertyAccess(
        {
          houseId: 'house-villa-oceanic',
          houseName: 'Villa Oceanic',
          devices: mockPropertyDevices,
        },
        {
          userIsPropertyMember: true,
          rules: [],
          planDefault: 'ALLOW',
          roleDefault: 'ALLOW',
        }
      );

      expect(propSummary.visibleDevicesCount).toBe(3);
      expect(propSummary.controllableDevicesCount).toBe(2); // Lights & Lock (not read-only sensor)
      expect(propSummary.activeDevicesCount).toBe(3); // All 3 authorized for view/access
    });

    it('includes authorized view-only sensors in Active Devices count', () => {
      const sensorOnlyProperty = {
        houseId: 'house-villa-oceanic',
        houseName: 'Villa Oceanic',
        devices: [
          {
            instanceId: 'device-temp-001',
            displayName: 'Temperature Sensor',
            modelName: 'Sensor TS10',
            category: 'SENSORS',
            roomId: 'room-salon',
            roomName: 'Grand Salon',
            commands: [
              { capabilityId: 'cap-temp', code: 'READ_STATE' as const, label: 'Read Temp', risk: 'READ_ONLY' as const },
            ],
            isInstalled: true,
            isOnline: true,
          },
          {
            instanceId: 'device-motion-001',
            displayName: 'Motion Sensor',
            modelName: 'Motion MS20',
            category: 'SENSORS',
            roomId: 'room-salon',
            roomName: 'Grand Salon',
            commands: [
              { capabilityId: 'cap-motion', code: 'READ_STATE' as const, label: 'Read Motion', risk: 'READ_ONLY' as const },
            ],
            isInstalled: true,
            isOnline: true,
          },
        ],
      };

      const summary = evaluateOwnerPropertyAccess(sensorOnlyProperty, {
        userIsPropertyMember: true,
        rules: [],
        planDefault: 'ALLOW',
        roleDefault: 'ALLOW',
      });

      expect(summary.visibleDevicesCount).toBe(2);
      expect(summary.activeDevicesCount).toBe(2); // Both view-only sensors are authorized
      expect(summary.controllableDevicesCount).toBe(0); // None are controllable
    });

    it('keeps offline devices counted in authorized Active Devices metric', () => {
      const offlineDevices = [
        {
          instanceId: 'device-light-001',
          displayName: 'Ceiling Lights (Offline)',
          modelName: 'Light Bridge 200',
          category: 'LIGHTING',
          roomId: 'room-salon',
          roomName: 'Grand Salon',
          commands: [
            { capabilityId: 'cap-light', code: 'TURN_ON' as const, label: 'Turn On', risk: 'STANDARD' as const },
          ],
          isInstalled: true,
          isOnline: false, // OFFLINE operational state
        },
      ];

      const summary = evaluateOwnerPropertyAccess(
        { houseId: 'house-villa-oceanic', houseName: 'Villa Oceanic', devices: offlineDevices },
        { userIsPropertyMember: true, rules: [], planDefault: 'ALLOW', roleDefault: 'ALLOW' }
      );

      // Authorization count is separate from operational availability
      expect(summary.activeDevicesCount).toBe(1);
    });

    it('excludes devices where canView is false from authorized Active Devices', () => {
      const hiddenDevices = [
        {
          instanceId: 'device-light-hidden',
          displayName: 'Decommissioned Light',
          modelName: 'Light Bridge 200',
          category: 'LIGHTING',
          roomId: 'room-salon',
          roomName: 'Grand Salon',
          commands: [
            { capabilityId: 'cap-light', code: 'TURN_ON' as const, label: 'Turn On', risk: 'STANDARD' as const },
          ],
          isInstalled: true,
          isHidden: true, // Hidden
        },
      ];

      const summary = evaluateOwnerPropertyAccess(
        { houseId: 'house-villa-oceanic', houseName: 'Villa Oceanic', devices: hiddenDevices },
        { userIsPropertyMember: true, rules: [], planDefault: 'ALLOW', roleDefault: 'ALLOW' }
      );

      expect(summary.visibleDevicesCount).toBe(0);
      expect(summary.activeDevicesCount).toBe(0);
    });

    it('excludes cross-tenant devices from authorized Active Devices', () => {
      const summary = evaluateOwnerPropertyAccess(
        { houseId: 'house-villa-oceanic', houseName: 'Villa Oceanic', devices: mockPropertyDevices },
        {
          userIsPropertyMember: true,
          userTenantId: 'tenant-external-02',
          propertyTenantId: 'tenant-casahost-global-01',
          rules: [],
          planDefault: 'ALLOW',
          roleDefault: 'ALLOW',
        }
      );

      expect(summary.visibleDevicesCount).toBe(0);
      expect(summary.activeDevicesCount).toBe(0);
    });

    it('excludes uninstalled warehouse items from authorized Active Devices', () => {
      const warehouseDevices = [
        {
          instanceId: 'device-warehouse-spare',
          displayName: 'Warehouse Stock Dimmer',
          modelName: 'Dimmer 100',
          category: 'LIGHTING',
          roomId: 'room-utility',
          roomName: 'Utility Room',
          commands: [
            { capabilityId: 'cap-dim', code: 'TURN_ON' as const, label: 'Turn On', risk: 'STANDARD' as const },
          ],
          isInstalled: false, // Warehouse stock, uninstalled
        },
      ];

      const summary = evaluateOwnerPropertyAccess(
        { houseId: 'house-villa-oceanic', houseName: 'Villa Oceanic', devices: warehouseDevices },
        { userIsPropertyMember: true, rules: [], planDefault: 'ALLOW', roleDefault: 'ALLOW' }
      );

      expect(summary.visibleDevicesCount).toBe(0);
      expect(summary.activeDevicesCount).toBe(0);
    });

    it('denies access with PLAN_RESTRICTION when planDefault is DENY without explicit rule', () => {
      const result = resolveOwnerDevicePermission({
        ...baseInput,
        planDefault: 'DENY',
        roleDefault: 'ALLOW',
      });
      expect(result.decision).toBe('DENY');
      expect(result.source).toBe('PLAN_POLICY');
      expect(result.reasonCode).toBe('PLAN_RESTRICTION');
    });
  });
});
