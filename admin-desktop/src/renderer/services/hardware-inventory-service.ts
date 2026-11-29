import type {
  CreateHardwareAssetInput,
  HardwareAsset,
  HardwareAssetFilters,
  HardwareAssetPage,
  HardwareAssetStatus,
  HardwareInventoryRepository,
} from '../repositories/interfaces';

export class HardwareInventoryService {
  public constructor(private readonly repository: HardwareInventoryRepository) {}
  public readonly list = (filters: HardwareAssetFilters): Promise<HardwareAssetPage> => this.repository.list(filters);
  public readonly get = (id: number): Promise<HardwareAsset> => this.repository.get(id);
  public readonly create = (input: CreateHardwareAssetInput): Promise<HardwareAsset> => this.repository.create(input);
  public readonly update = (id: number, input: CreateHardwareAssetInput): Promise<HardwareAsset> => this.repository.update(id, input);
  public readonly transition = (id: number, status: HardwareAssetStatus): Promise<HardwareAsset> => this.repository.transition(id, status);
  public readonly delete = (id: number): Promise<void> => this.repository.delete(id);
}
