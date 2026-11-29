import type { AllocateRoomDeviceInput, RoomConfiguration, RoomConfiguratorRepository } from '../repositories/interfaces';

export class RoomConfiguratorService {
  public constructor(private readonly repository: RoomConfiguratorRepository) {}

  public readonly getSnapshot = (roomId: string) => this.repository.getSnapshot(roomId);
  public readonly saveConfiguration = (roomId: string, configuration: RoomConfiguration) => this.repository.saveConfiguration(roomId, configuration);
  public readonly allocateDevice = (input: AllocateRoomDeviceInput) => this.repository.allocateDevice(input);
  public readonly unassignDevice = (roomId: string, deviceRecordId: string) => this.repository.unassignDevice(roomId, deviceRecordId);
  public readonly toggleAutomation = (roomId: string, automationId: string, enabled: boolean) => this.repository.toggleAutomation(roomId, automationId, enabled);
}
