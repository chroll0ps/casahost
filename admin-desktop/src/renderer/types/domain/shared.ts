export type Brand<TValue, TBrand extends string> = TValue & {
  readonly __brand: TBrand;
};

export type AdminUserId = Brand<string, 'AdminUserId'>;
export type UserId = Brand<string, 'UserId'>;
export type HouseId = Brand<string, 'HouseId'>;
export type HouseMemberId = Brand<string, 'HouseMemberId'>;
export type RoomId = Brand<string, 'RoomId'>;
export type ManagementPlanId = Brand<string, 'ManagementPlanId'>;
export type PlanModuleId = Brand<string, 'PlanModuleId'>;
export type ContractId = Brand<string, 'ContractId'>;
export type DeviceCatalogItemId = Brand<string, 'DeviceCatalogItemId'>;
export type DeviceModelId = Brand<string, 'DeviceModelId'>;
export type DeviceInventoryItemId = Brand<string, 'DeviceInventoryItemId'>;
export type DeviceInstanceId = Brand<string, 'DeviceInstanceId'>;
export type DeviceCapabilityId = Brand<string, 'DeviceCapabilityId'>;
export type DeviceCommandDefinitionId = Brand<string, 'DeviceCommandDefinitionId'>;
export type PropertyDeviceAssignmentId = Brand<string, 'PropertyDeviceAssignmentId'>;
export type RoomDeviceAssignmentId = Brand<string, 'RoomDeviceAssignmentId'>;
export type UserDevicePermissionId = Brand<string, 'UserDevicePermissionId'>;
export type UserDeviceCapabilityPermissionId = Brand<
  string,
  'UserDeviceCapabilityPermissionId'
>;
export type ActivationCodeId = Brand<string, 'ActivationCodeId'>;
export type TrustedDeviceId = Brand<string, 'TrustedDeviceId'>;
export type WebSessionId = Brand<string, 'WebSessionId'>;
export type WebLoginChallengeId = Brand<string, 'WebLoginChallengeId'>;
export type AuditEventId = Brand<string, 'AuditEventId'>;
export type AlertId = Brand<string, 'AlertId'>;
export type EnergyMetricId = Brand<string, 'EnergyMetricId'>;
export type MaintenanceEventId = Brand<string, 'MaintenanceEventId'>;

export type IsoDate = Brand<string, 'IsoDate'>;
export type IsoDateTime = Brand<string, 'IsoDateTime'>;

export type EntityTimestamps = {
  readonly createdAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
};

export type PostalAddress = {
  readonly line1: string;
  readonly line2?: string;
  readonly city: string;
  readonly region?: string;
  readonly postalCode?: string;
  readonly countryCode: string;
};

export type GeoCoordinates = {
  readonly latitude: number;
  readonly longitude: number;
};

