import type { DeviceCommandCode } from './devices';
import type {
  DeviceEvaluationSummary,
  EffectivePermissionExplanation,
  PermissionDecision,
  PermissionResolutionReasonCode,
  PermissionScope,
  PermissionSource,
  PropertyEvaluationSummary,
  DiagnosticStepTrace,
  DeviceCommandEvaluation,
} from './permissions';
import type { DeviceCapabilityId, DeviceInstanceId, HouseId, RoomId } from './shared';

export type OwnerPolicyRule = {
  readonly id: string;
  readonly scope: PermissionScope;
  readonly decision: PermissionDecision;
};

export type PermissionResolutionInput = {
  readonly userTenantId?: string | undefined;
  readonly propertyTenantId?: string | undefined;
  readonly isCrossTenant?: boolean | undefined;
  readonly userIsPropertyMember: boolean;
  readonly roomInScope?: boolean | undefined;
  readonly isDeviceInstalled?: boolean | undefined;
  readonly isDeviceHidden?: boolean | undefined;
  readonly isReadOnlyDevice?: boolean | undefined;
  readonly houseId: string;
  readonly roomId: string;
  readonly deviceInstanceId: string;
  readonly capabilityId: string;
  readonly command: DeviceCommandCode;
  readonly supportedCommands: readonly DeviceCommandCode[];
  readonly safetyDeniedCommands: readonly DeviceCommandCode[];
  readonly rules: readonly OwnerPolicyRule[];
  readonly planDefault: Exclude<PermissionDecision, 'INHERIT'>;
  readonly roleDefault: Exclude<PermissionDecision, 'INHERIT'>;
  readonly temporaryRestriction?: {
    readonly active: boolean;
    readonly reason?: string | undefined;
  } | undefined;
};

const sourceFor = (kind: PermissionScope['kind']): PermissionSource =>
  kind === 'CAPABILITY'
    ? 'CAPABILITY_POLICY'
    : kind === 'DEVICE'
      ? 'DEVICE_POLICY'
      : kind === 'ROOM'
        ? 'ROOM_POLICY'
        : 'PROPERTY_POLICY';

const sameRule = (rule: OwnerPolicyRule, input: PermissionResolutionInput) => {
  if (rule.scope.houseId !== input.houseId) return false;
  if (rule.scope.kind === 'PROPERTY') return true;
  if (rule.scope.kind === 'ROOM') return rule.scope.roomId === input.roomId;
  if (rule.scope.kind === 'DEVICE') return rule.scope.deviceInstanceId === input.deviceInstanceId;
  return (
    rule.scope.deviceInstanceId === input.deviceInstanceId &&
    rule.scope.capabilityId === input.capabilityId &&
    rule.scope.command === input.command
  );
};

const isReadOnlyCommand = (cmd: DeviceCommandCode): boolean =>
  cmd === 'READ_STATE' || cmd === 'READ_EVENTS' || cmd === 'VIEW_STATUS';

/**
 * ============================================================================
 * CASAHOST REFERENCE AUTHORIZATION SPECIFICATION (GLOBAL PHASE 25 PARITY)
 * ============================================================================
 * 
 * FRONTEND AUTHORITY BOUNDARY:
 * This resolver is the REFERENCE SPECIFICATION and UI calculator for Admin Desktop:
 *  - Interactive Device Permissions administration UX
 *  - Owner Experience Preview in mock/admin view
 *  - Effective Authorized Devices metric calculations
 *  - Diagnostic Permission Simulator tool
 *
 * SERVER-SIDE SECURITY AUTHORITY (GLOBAL PHASE 25):
 *  - Spring Boot backend authorization service is the SOLE FINAL AUTHORITATIVE
 *    SECURITY AUTHORITY for live REST/SSE requests and device actuation commands.
 *  - Spring Boot enforces the identical deterministic invariant hierarchy independently
 *    and NEVER trusts an ALLOW decision from client requests.
 *  - Owner Web & Mobile apps receive computed effective permissions from Spring Boot.
 *  - There is ZERO runtime source coupling between Admin Desktop and Owner Web.
 *
 * DETERMINISTIC EVALUATION INVARIANTS:
 *  1. CROSS_TENANT            -> DENY (Strict tenant isolation boundary)
 *  2. NO_PROPERTY_MEMBERSHIP  -> DENY (User lacks active role on property)
 *  3. ROOM_OUT_OF_SCOPE       -> DENY (Requested room outside authorized physical zone)
 *  4. DEVICE_NOT_INSTALLED    -> DENY (Unallocated/warehouse inventory)
 *  5. DEVICE_HIDDEN           -> DENY (Administrative deactivation)
 *  6. UNSUPPORTED_CAPABILITY  -> DENY (Hardware model does not support command)
 *  7. ADMINISTRATIVE_RESTRICT -> DENY (Safety-locked commands restricted for owners)
 *  8. VIEW_ONLY               -> DENY (Actuator command sent to telemetry sensor)
 *  9. TEMPORARY_RESTRICTION   -> DENY (Active maintenance hold)
 * 10. EXPLICIT_DENY           -> DENY (Explicit policy rule at capability/device/room/prop)
 * 11. VALID_AUTHORIZATION     -> ALLOW (Explicit grant or role baseline fallback)
 */

export function resolveOwnerDevicePermission(input: PermissionResolutionInput): EffectivePermissionExplanation {
  const capabilityScope: PermissionScope = {
    kind: 'CAPABILITY',
    houseId: input.houseId as HouseId,
    deviceInstanceId: input.deviceInstanceId as DeviceInstanceId,
    capabilityId: input.capabilityId as DeviceCapabilityId,
    command: input.command,
  };

  const trace: DiagnosticStepTrace[] = [];

  // 1. Tenant Isolation
  const crossTenant = Boolean(
    input.isCrossTenant ||
      (input.userTenantId && input.propertyTenantId && input.userTenantId !== input.propertyTenantId)
  );
  if (crossTenant) {
    trace.push({
      stepName: 'Tenant Isolation',
      passed: false,
      description: 'Cross-tenant access attempted. Tenant boundary strictly enforced.',
      code: 'CROSS_TENANT',
    });
    return {
      decision: 'DENY',
      source: 'PROPERTY_MEMBERSHIP',
      scope: capabilityScope,
      reasonCode: 'CROSS_TENANT',
      reason: 'User belongs to a different tenant organization and cannot access this property.',
      evaluatedRuleIds: [],
      canView: false,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'Tenant Isolation',
    passed: true,
    description: 'Tenant organization isolation confirmed.',
    code: 'PASSED',
  });

  // 2. Property Membership
  if (!input.userIsPropertyMember) {
    trace.push({
      stepName: 'Property Membership',
      passed: false,
      description: 'User has no active role or membership on this property.',
      code: 'NO_PROPERTY_MEMBERSHIP',
    });
    return {
      decision: 'DENY',
      source: 'PROPERTY_MEMBERSHIP',
      scope: capabilityScope,
      reasonCode: 'NO_PROPERTY_MEMBERSHIP',
      reason: 'The user is not an active member of this property.',
      evaluatedRuleIds: [],
      canView: false,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'Property Membership',
    passed: true,
    description: 'User has an active property membership.',
    code: 'PASSED',
  });

  // 3. Room Scope
  if (input.roomInScope === false) {
    trace.push({
      stepName: 'Room Scope',
      passed: false,
      description: 'Requested room is outside the user authorized physical boundary.',
      code: 'ROOM_OUT_OF_SCOPE',
    });
    return {
      decision: 'DENY',
      source: 'ROOM_POLICY',
      scope: capabilityScope,
      reasonCode: 'ROOM_OUT_OF_SCOPE',
      reason: 'The requested room is not within the user authorized access boundary.',
      evaluatedRuleIds: [],
      canView: false,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'Room Scope',
    passed: true,
    description: 'Room is within authorized property boundary.',
    code: 'PASSED',
  });

  // 4. Device Installation & Hidden State
  if (input.isDeviceInstalled === false) {
    trace.push({
      stepName: 'Hardware Allocation',
      passed: false,
      description: 'Device instance is not currently installed or allocated to this property.',
      code: 'DEVICE_NOT_INSTALLED',
    });
    return {
      decision: 'DENY',
      source: 'DEVICE_POLICY',
      scope: capabilityScope,
      reasonCode: 'DEVICE_NOT_INSTALLED',
      reason: 'Device instance is not installed or active in this property.',
      evaluatedRuleIds: [],
      canView: false,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  if (input.isDeviceHidden) {
    trace.push({
      stepName: 'Hardware Visibility',
      passed: false,
      description: 'Device has been hidden or deactivated from owner view.',
      code: 'DEVICE_HIDDEN',
    });
    return {
      decision: 'DENY',
      source: 'DEVICE_POLICY',
      scope: capabilityScope,
      reasonCode: 'DEVICE_HIDDEN',
      reason: 'Device has been hidden or deactivated by system administrators.',
      evaluatedRuleIds: [],
      canView: false,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'Hardware Allocation',
    passed: true,
    description: 'Device instance is installed and visible.',
    code: 'PASSED',
  });

  // 5. Device Model Capability Support
  if (!input.supportedCommands.includes(input.command)) {
    trace.push({
      stepName: 'Device Model Capabilities',
      passed: false,
      description: `Device model does not support ${input.command}.`,
      code: 'UNSUPPORTED_CAPABILITY',
    });
    return {
      decision: 'DENY',
      source: 'DEVICE_CAPABILITY',
      scope: capabilityScope,
      reasonCode: 'UNSUPPORTED_CAPABILITY',
      reason: `Installed device model does not support ${input.command}.`,
      evaluatedRuleIds: [],
      canView: true,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'Device Model Capabilities',
    passed: true,
    description: `Device model natively supports ${input.command}.`,
    code: 'PASSED',
  });

  // 6. System Safety / Administrative Boundary
  if (input.safetyDeniedCommands.includes(input.command)) {
    trace.push({
      stepName: 'System Safety Boundary',
      passed: false,
      description: `CASAHOST system safety permanently restricts administrative command: ${input.command}.`,
      code: 'ADMINISTRATIVE_RESTRICTION',
    });
    return {
      decision: 'DENY',
      source: 'SYSTEM_SAFETY',
      scope: capabilityScope,
      reasonCode: 'ADMINISTRATIVE_RESTRICTION',
      reason: 'CASAHOST system safety permanently restricts this administrative command.',
      evaluatedRuleIds: [],
      canView: true,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'System Safety Boundary',
    passed: true,
    description: 'Command is within ordinary owner operational capability boundary.',
    code: 'PASSED',
  });

  // 7. Read-Only Sensor Protection
  if (input.isReadOnlyDevice && !isReadOnlyCommand(input.command)) {
    trace.push({
      stepName: 'Read-Only Sensor Protection',
      passed: false,
      description: 'Read-only sensor cannot accept control actuator commands.',
      code: 'VIEW_ONLY',
    });
    return {
      decision: 'DENY',
      source: 'DEVICE_CAPABILITY',
      scope: capabilityScope,
      reasonCode: 'VIEW_ONLY',
      reason: 'This device is a telemetry sensor and only supports view/read actions.',
      evaluatedRuleIds: [],
      canView: true,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  if (input.isReadOnlyDevice) {
    trace.push({
      stepName: 'Read-Only Sensor Protection',
      passed: true,
      description: 'Telemetry read action permitted on sensor.',
      code: 'PASSED',
    });
  }

  // 8. Temporary Restrictions
  if (input.temporaryRestriction?.active) {
    trace.push({
      stepName: 'Temporary Policy Restriction',
      passed: false,
      description: input.temporaryRestriction.reason ?? 'Access is temporarily restricted.',
      code: 'TEMPORARY_RESTRICTION',
    });
    return {
      decision: 'DENY',
      source: 'TEMPORARY_POLICY',
      scope: capabilityScope,
      reasonCode: 'TEMPORARY_RESTRICTION',
      reason: input.temporaryRestriction.reason ?? 'Access to this resource is temporarily suspended.',
      evaluatedRuleIds: [],
      canView: true,
      canControl: false,
      diagnosticTrace: trace,
    };
  }
  trace.push({
    stepName: 'Temporary Policy Restriction',
    passed: true,
    description: 'No active temporary locks or suspensions.',
    code: 'PASSED',
  });

  // 9. Explicit Rule Hierarchy Cascade (CAPABILITY -> DEVICE -> ROOM -> PROPERTY)
  const relevant = input.rules.filter((rule) => sameRule(rule, input));
  const evaluatedRuleIds = relevant.map((rule) => rule.id);

  for (const kind of ['CAPABILITY', 'DEVICE', 'ROOM', 'PROPERTY'] as const) {
    const rule = relevant.find((candidate) => candidate.scope.kind === kind && candidate.decision !== 'INHERIT');
    if (rule) {
      const decision = rule.decision as 'ALLOW' | 'DENY';
      const reasonCode: PermissionResolutionReasonCode = decision === 'ALLOW' ? 'VALID_AUTHORIZATION' : 'EXPLICIT_DENY';
      trace.push({
        stepName: 'Explicit Policy Rule',
        passed: decision === 'ALLOW',
        description: `${kind.charAt(0)}${kind.slice(1).toLowerCase()} policy explicitly ${decision.toLowerCase()}s this command.`,
        code: reasonCode,
      });
      return {
        decision,
        source: sourceFor(kind),
        scope: rule.scope,
        reasonCode,
        reason: `${kind.charAt(0)}${kind.slice(1).toLowerCase()} policy explicitly ${decision.toLowerCase()}s this command.`,
        evaluatedRuleIds,
        canView: true,
        canControl: decision === 'ALLOW',
        diagnosticTrace: trace,
      };
    }
  }

  // 10. Plan & Role Baseline Fallback
  if (input.planDefault === 'DENY') {
    trace.push({
      stepName: 'Subscription Plan Baseline',
      passed: false,
      description: 'Property subscription plan restricts access to this module.',
      code: 'PLAN_RESTRICTION',
    });
    return {
      decision: 'DENY',
      source: 'PLAN_POLICY',
      scope: capabilityScope,
      reasonCode: 'PLAN_RESTRICTION',
      reason: 'Current property subscription plan restricts access to this module.',
      evaluatedRuleIds,
      canView: true,
      canControl: false,
      diagnosticTrace: trace,
    };
  }

  const roleDecision = input.roleDefault;
  const baselineReasonCode: PermissionResolutionReasonCode =
    roleDecision === 'ALLOW' ? 'VALID_AUTHORIZATION' : 'BASELINE_FALLBACK';

  trace.push({
    stepName: 'Role Baseline Fallback',
    passed: roleDecision === 'ALLOW',
    description: `No explicit rule found. Owner role baseline defaults to ${roleDecision.toLowerCase()}.`,
    code: baselineReasonCode,
  });

  return {
    decision: roleDecision,
    source: 'ROLE_BASELINE',
    scope: capabilityScope,
    reasonCode: baselineReasonCode,
    reason: `No explicit rule applies; the owner role baseline ${roleDecision.toLowerCase()}s this command.`,
    evaluatedRuleIds,
    canView: true,
    canControl: roleDecision === 'ALLOW',
    diagnosticTrace: trace,
  };
}

export type DeviceEvaluationContext = {
  readonly instanceId: string;
  readonly displayName: string;
  readonly modelName: string;
  readonly category: string;
  readonly roomId: string;
  readonly roomName: string;
  readonly commands: readonly {
    readonly capabilityId: string;
    readonly code: DeviceCommandCode;
    readonly label: string;
    readonly risk: 'READ_ONLY' | 'STANDARD' | 'SENSITIVE' | 'ADMINISTRATIVE';
    readonly systemLocked?: boolean | undefined;
  }[];
  readonly isInstalled?: boolean | undefined;
  readonly isHidden?: boolean | undefined;
  readonly isOnline?: boolean | undefined;
};

/**
 * Evaluates full device access and produces a consolidated DeviceEvaluationSummary.
 * Used identically across Owner Experience Preview, Active Devices calculation, and Simulator.
 */
export function evaluateOwnerDeviceAccess(
  device: DeviceEvaluationContext,
  context: {
    readonly houseId: string;
    readonly userIsPropertyMember: boolean;
    readonly userTenantId?: string | undefined;
    readonly propertyTenantId?: string | undefined;
    readonly isCrossTenant?: boolean | undefined;
    readonly roomInScope?: boolean | undefined;
    readonly rules: readonly OwnerPolicyRule[];
    readonly planDefault: Exclude<PermissionDecision, 'INHERIT'>;
    readonly roleDefault: Exclude<PermissionDecision, 'INHERIT'>;
    readonly temporaryRestriction?: { readonly active: boolean; readonly reason?: string | undefined } | undefined;
  }
): DeviceEvaluationSummary {
  const isReadOnlyDevice = device.commands.every((c) => c.risk === 'READ_ONLY');
  const supportedCommandCodes = device.commands.map((c) => c.code);
  const safetyDeniedCommandCodes = device.commands.filter((c) => c.systemLocked).map((c) => c.code);

  const commandEvaluations: DeviceCommandEvaluation[] = device.commands.map((cmd) => {
    const result = resolveOwnerDevicePermission({
      userTenantId: context.userTenantId,
      propertyTenantId: context.propertyTenantId,
      isCrossTenant: context.isCrossTenant,
      userIsPropertyMember: context.userIsPropertyMember,
      roomInScope: context.roomInScope ?? true,
      isDeviceInstalled: device.isInstalled ?? true,
      isDeviceHidden: device.isHidden ?? false,
      isReadOnlyDevice,
      houseId: context.houseId,
      roomId: device.roomId,
      deviceInstanceId: device.instanceId,
      capabilityId: cmd.capabilityId,
      command: cmd.code,
      supportedCommands: supportedCommandCodes,
      safetyDeniedCommands: safetyDeniedCommandCodes,
      rules: context.rules,
      planDefault: context.planDefault,
      roleDefault: context.roleDefault,
      temporaryRestriction: context.temporaryRestriction,
    });

    return {
      command: cmd.code,
      label: cmd.label,
      risk: cmd.risk,
      decision: result.decision,
      source: result.source,
      reasonCode: result.reasonCode,
      reason: result.reason,
    };
  });

  const allowedCommands = commandEvaluations
    .filter((e) => e.decision === 'ALLOW')
    .map((e) => e.command);

  const deniedCommands = commandEvaluations
    .filter((e) => e.decision === 'DENY')
    .map((e) => e.command);

  const isCrossTenant = Boolean(
    context.isCrossTenant ||
      (context.userTenantId && context.propertyTenantId && context.userTenantId !== context.propertyTenantId)
  );

  const canView =
    context.userIsPropertyMember &&
    !isCrossTenant &&
    (device.isInstalled ?? true) &&
    !(device.isHidden ?? false) &&
    (context.roomInScope ?? true);

  const canControl = allowedCommands.some(
    (cmd) => !isReadOnlyCommand(cmd)
  );

  return {
    instanceId: device.instanceId as DeviceInstanceId,
    displayName: device.displayName,
    modelName: device.modelName,
    category: device.category,
    roomId: device.roomId as RoomId,
    roomName: device.roomName,
    canView,
    canControl,
    allowedCommands,
    deniedCommands,
    commandEvaluations,
  };
}

/**
 * Evaluates entire property device access for a user.
 * Returns consistent Active Devices count and Owner Experience Preview data.
 */
export function evaluateOwnerPropertyAccess(
  property: {
    readonly houseId: string;
    readonly houseName: string;
    readonly devices: readonly DeviceEvaluationContext[];
  },
  context: {
    readonly userIsPropertyMember: boolean;
    readonly userTenantId?: string | undefined;
    readonly propertyTenantId?: string | undefined;
    readonly isCrossTenant?: boolean | undefined;
    readonly rules: readonly OwnerPolicyRule[];
    readonly planDefault: Exclude<PermissionDecision, 'INHERIT'>;
    readonly roleDefault: Exclude<PermissionDecision, 'INHERIT'>;
    readonly temporaryRestriction?: { readonly active: boolean; readonly reason?: string | undefined } | undefined;
  }
): PropertyEvaluationSummary {
  const evaluatedDevices = property.devices.map((d) =>
    evaluateOwnerDeviceAccess(d, {
      houseId: property.houseId,
      userIsPropertyMember: context.userIsPropertyMember,
      userTenantId: context.userTenantId,
      propertyTenantId: context.propertyTenantId,
      isCrossTenant: context.isCrossTenant,
      rules: context.rules,
      planDefault: context.planDefault,
      roleDefault: context.roleDefault,
      temporaryRestriction: context.temporaryRestriction,
    })
  );

  const visibleDevices = evaluatedDevices.filter((d) => d.canView);
  const controllableDevices = evaluatedDevices.filter((d) => d.canControl);

  // Exact Business Definition of Authorized Devices (Approved Phase 14 'Active Devices' metric):
  // User is active property member + Device is assigned/installed & visible (canView === true).
  // Includes legitimate view-only sensors (Temperature, Motion, Smoke, Environment) authorized for view.
  // Independent of device physical runtime ONLINE/OFFLINE status (operational availability).
  const activeDevices = evaluatedDevices.filter((d) => d.canView);

  return {
    houseId: property.houseId as HouseId,
    houseName: property.houseName,
    userIsPropertyMember: context.userIsPropertyMember,
    visibleDevicesCount: visibleDevices.length,
    controllableDevicesCount: controllableDevices.length,
    activeDevicesCount: activeDevices.length,
    devices: evaluatedDevices,
  };
}
