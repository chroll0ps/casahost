import type {
  AllocateInventoryUnitInput,
  DeviceInventoryDashboardFilters,
  DeviceInventoryDashboardRepository,
  RegisterInventoryDeviceInput,
} from '../repositories/interfaces';

export class DeviceInventoryService {
  public constructor(private readonly repository: DeviceInventoryDashboardRepository) {}
  public readonly getSnapshot = (filters: DeviceInventoryDashboardFilters) => this.repository.getSnapshot(filters);
  public readonly registerDevice = (input: RegisterInventoryDeviceInput) => this.repository.registerDevice(input);
  public readonly reserveUnit = (input: AllocateInventoryUnitInput) => this.repository.reserveUnit(input);
  public readonly releaseUnit = (unitId: string) => this.repository.releaseUnit(unitId);
  public readonly markAttention = (unitId: string) => this.repository.markAttention(unitId);
}
