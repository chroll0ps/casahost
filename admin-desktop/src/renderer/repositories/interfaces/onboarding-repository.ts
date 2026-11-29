import type { UserId } from '../../types/domain';

export type OnboardingOwnerOption = {
  readonly id: UserId;
  readonly displayName: string;
  readonly avatarAssetId?: string;
};

export type PropertyOnboardingConfiguration = {
  readonly owners: readonly OnboardingOwnerOption[];
  readonly cities: readonly string[];
};

export type ActivatePropertyInput = {
  readonly propertyName: string;
  readonly propertyCode: string;
  readonly city: string;
  readonly address: string;
  readonly ownerId?: string | undefined;
  readonly contractStartDate?: string | undefined;
  readonly rooms?: ReadonlyArray<{ readonly name: string; readonly type: string }> | undefined;
  readonly planId?: string | undefined;
  readonly selectedModuleIds?: ReadonlyArray<string> | undefined;
};

export type ActivationReadinessSummary = {
  readonly propertyId: number;
  readonly configurationReady: boolean;
  readonly operationalReady: boolean;
  readonly readinessScore: number;

  readonly property: {
    readonly ready: boolean;
    readonly name: string;
    readonly code: string;
    readonly ownerName: string;
    readonly location: string;
    readonly status: string;
  };

  readonly rooms: {
    readonly ready: boolean;
    readonly count: number;
    readonly roomNames: readonly string[];
  };

  readonly controllers: {
    readonly ready: boolean;
    readonly count: number;
    readonly items: ReadonlyArray<{
      readonly id: number;
      readonly controllerKey: string;
      readonly name: string;
      readonly controllerType: string;
      readonly availability: string;
      readonly configurationVersion: number;
      readonly appliedConfigurationVersion?: number | null;
      readonly ready: boolean;
    }>;
  };

  readonly devices: {
    readonly ready: boolean;
    readonly count: number;
    readonly items: ReadonlyArray<{
      readonly id: number;
      readonly displayName: string;
      readonly deviceType: string;
      readonly roomName: string;
      readonly controllerName: string;
      readonly ready: boolean;
    }>;
  };

  readonly capabilities: {
    readonly ready: boolean;
    readonly count: number;
    readonly valid: boolean;
  };

  readonly bindings: {
    readonly ready: boolean;
    readonly configuredCount: number;
    readonly totalDevices: number;
  };

  readonly connectivity: {
    readonly ready: boolean;
    readonly onlineCount: number;
    readonly totalControllers: number;
  };

  readonly owner: {
    readonly ready: boolean;
    readonly name: string;
    readonly email: string;
    readonly pinConfigured: boolean;
  };

  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
};

export type OnboardingRoom = {
  readonly id: number;
  readonly propertyId: number;
  readonly name: string;
  readonly type: string;
};

export type OnboardingControllerNode = {
  readonly id: number;
  readonly controllerKey: string;
  readonly name: string;
  readonly controllerType: string;
  readonly propertyId: number;
  readonly roomId?: number | null;
  readonly boxId?: string | null;
  readonly hardwareUid?: string | null;
  readonly macAddress?: string | null;
  readonly firmwareVersion?: string | null;
  readonly status: string;
  readonly provisioningMode?: 'PHYSICAL' | 'SIMULATION';
  readonly hardwareAssetId?: number | null;
  readonly hardwareAssetName?: string | null;
  readonly hardwareAssetUid?: string | null;
  readonly hardwareAssetStatus?: string | null;
  readonly hardwareAssignedAt?: string | null;
};

export type OnboardingHardwareAsset = {
  readonly id: number;
  readonly assetName: string;
  readonly hardwareType: string;
  readonly hardwareUid: string;
  readonly model?: string | null;
  readonly status: string;
};

export type OnboardingControllableDevice = {
  readonly id: number;
  readonly deviceKey: string;
  readonly displayName: string;
  readonly deviceType: string;
  readonly configurationStatus: string;
  readonly propertyId: number;
  readonly roomId?: number | null;
  readonly controllerNodeId?: number | null;
  readonly bindingType?: string | null;
  readonly bindingConfig?: string | null;
  readonly capabilities: ReadonlyArray<{
    readonly id?: number;
    readonly capabilityCode: string;
    readonly valueType?: string;
    readonly minValue?: number | null;
    readonly maxValue?: number | null;
    readonly unit?: string | null;
    readonly allowedValuesJson?: string | null;
  }>;
};

export type DeviceBindingDto = {
  readonly bindingType: string;
  readonly bindingConfig: string;
};

export interface OnboardingRepository {
  getConfiguration(): Promise<PropertyOnboardingConfiguration>;
  activateProperty(input: ActivatePropertyInput): Promise<{ readonly id: string; readonly name: string }>;
  
  // Staged Onboarding & Commissioning APIs
  getActivationReadiness(propertyId: string | number): Promise<ActivationReadinessSummary>;
  activatePropertyDirect(propertyId: string | number): Promise<{ readonly id: number; readonly status: string }>;
  
  getRooms(propertyId: string | number): Promise<readonly OnboardingRoom[]>;
  createRoom(propertyId: string | number, room: { name: string; type: string }): Promise<OnboardingRoom>;
  deleteRoom(propertyId: string | number, roomId: number): Promise<void>;

  getControllerNodes(propertyId: string | number): Promise<readonly OnboardingControllerNode[]>;
  getAvailableHardwareAssets(controllerType: string): Promise<readonly OnboardingHardwareAsset[]>;
  createControllerNode(propertyId: string | number, controller: { name: string; controllerType: string; roomId?: number | null; provisioningMode?: 'PHYSICAL' | 'SIMULATION'; hardwareAssetId?: number | null }): Promise<OnboardingControllerNode>;
  deleteControllerNode(propertyId: string | number, controllerId: number): Promise<void>;

  getControllableDevices(propertyId: string | number): Promise<readonly OnboardingControllableDevice[]>;
  createControllableDevice(propertyId: string | number, device: { displayName: string; deviceType: string; roomId?: number | null; controllerNodeId?: number | null; capabilities?: Array<{ capabilityCode: string; valueType?: string }> }): Promise<OnboardingControllableDevice>;
  updateControllableDevice(propertyId: string | number, deviceId: number, device: { displayName: string; deviceType: string; roomId?: number | null; controllerNodeId?: number | null; capabilities?: Array<{ capabilityCode: string; valueType?: string }> }): Promise<OnboardingControllableDevice>;
  deleteControllableDevice(propertyId: string | number, deviceId: number): Promise<void>;

  getDeviceBinding(deviceId: number): Promise<DeviceBindingDto | null>;
  saveDeviceBinding(deviceId: number, bindingType: string, bindingConfig: string): Promise<DeviceBindingDto>;
}
