import type { OnboardingRepository } from '../repositories/interfaces';

export class PropertyOnboardingService {
  constructor(private readonly repository: OnboardingRepository) {}

  readonly getConfiguration = () => this.repository.getConfiguration();
  readonly activateProperty = (input: import('../repositories/interfaces').ActivatePropertyInput) =>
    this.repository.activateProperty(input);

  readonly getActivationReadiness = (propertyId: string | number) => this.repository.getActivationReadiness(propertyId);
  readonly activatePropertyDirect = (propertyId: string | number) => this.repository.activatePropertyDirect(propertyId);

  readonly getRooms = (propertyId: string | number) => this.repository.getRooms(propertyId);
  readonly createRoom = (propertyId: string | number, room: { name: string; type: string }) => this.repository.createRoom(propertyId, room);
  readonly deleteRoom = (propertyId: string | number, roomId: number) => this.repository.deleteRoom(propertyId, roomId);

  readonly getControllerNodes = (propertyId: string | number) => this.repository.getControllerNodes(propertyId);
  readonly getAvailableHardwareAssets = (controllerType: string) => this.repository.getAvailableHardwareAssets(controllerType);
  readonly createControllerNode = (propertyId: string | number, controller: { name: string; controllerType: string; roomId?: number | null; provisioningMode?: 'PHYSICAL' | 'SIMULATION'; hardwareAssetId?: number | null }) => this.repository.createControllerNode(propertyId, controller);
  readonly deleteControllerNode = (propertyId: string | number, controllerId: number) => this.repository.deleteControllerNode(propertyId, controllerId);

  readonly getControllableDevices = (propertyId: string | number) => this.repository.getControllableDevices(propertyId);
  readonly createControllableDevice = (propertyId: string | number, device: { displayName: string; deviceType: string; roomId?: number | null; controllerNodeId?: number | null; capabilities?: Array<{ capabilityCode: string; valueType?: string }> }) => this.repository.createControllableDevice(propertyId, device);
  readonly updateControllableDevice = (propertyId: string | number, deviceId: number, device: { displayName: string; deviceType: string; roomId?: number | null; controllerNodeId?: number | null; capabilities?: Array<{ capabilityCode: string; valueType?: string }> }) => this.repository.updateControllableDevice(propertyId, deviceId, device);
  readonly deleteControllableDevice = (propertyId: string | number, deviceId: number) => this.repository.deleteControllableDevice(propertyId, deviceId);

  readonly getDeviceBinding = (deviceId: number) => this.repository.getDeviceBinding(deviceId);
  readonly saveDeviceBinding = (deviceId: number, bindingType: string, bindingConfig: string) => this.repository.saveDeviceBinding(deviceId, bindingType, bindingConfig);
}
