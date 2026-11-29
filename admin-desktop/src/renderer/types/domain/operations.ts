import type {
  AlertId,
  AuditEventId,
  AdminUserId,
  DeviceInstanceId,
  EnergyMetricId,
  EntityTimestamps,
  HouseId,
  IsoDateTime,
  MaintenanceEventId,
  RoomId,
  UserId,
} from './shared';

export type AuditActor =
  | { readonly kind: 'ADMIN_USER'; readonly adminUserId: AdminUserId }
  | { readonly kind: 'USER'; readonly userId: UserId }
  | { readonly kind: 'SYSTEM' };

export type AuditTarget =
  | { readonly kind: 'HOUSE'; readonly houseId: HouseId }
  | { readonly kind: 'ROOM'; readonly roomId: RoomId }
  | { readonly kind: 'DEVICE'; readonly deviceInstanceId: DeviceInstanceId }
  | { readonly kind: 'USER'; readonly userId: UserId }
  | { readonly kind: 'SECURITY_RECORD'; readonly recordId: string };

export type AuditEvent = {
  readonly id: AuditEventId;
  readonly occurredAt: IsoDateTime;
  readonly actor: AuditActor;
  readonly action: string;
  readonly target: AuditTarget;
  readonly changes?: Readonly<Record<string, { readonly previous: unknown; readonly next: unknown }>>;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
};

export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export type Alert = EntityTimestamps & {
  readonly id: AlertId;
  readonly houseId: HouseId;
  readonly roomId?: RoomId;
  readonly deviceInstanceId?: DeviceInstanceId;
  readonly severity: AlertSeverity;
  readonly status: AlertStatus;
  readonly code: string;
  readonly title: string;
  readonly message: string;
  readonly resolvedAt?: IsoDateTime;
};

export type EnergyMetric = {
  readonly id: EnergyMetricId;
  readonly houseId: HouseId;
  readonly deviceInstanceId?: DeviceInstanceId;
  readonly measuredAt: IsoDateTime;
  readonly value: number;
  readonly unit: 'W' | 'KW' | 'KWH';
};

export type MaintenanceStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type MaintenanceEvent = EntityTimestamps & {
  readonly id: MaintenanceEventId;
  readonly houseId: HouseId;
  readonly deviceInstanceId?: DeviceInstanceId;
  readonly title: string;
  readonly status: MaintenanceStatus;
  readonly scheduledFor: IsoDateTime;
  readonly completedAt?: IsoDateTime;
};

export type HealthState = 'HEALTHY' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN';

export type SystemHealth = {
  readonly checkedAt: IsoDateTime;
  readonly connectivity: HealthState;
  readonly deviceNetwork: HealthState;
  readonly backendServices: HealthState;
  readonly backup: HealthState;
};

