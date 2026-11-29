import type { PropertyDetailsRepository, PropertyDetailsSnapshot } from '../repositories/interfaces';

export class PropertyDetailsService {
  public constructor(private readonly repository: PropertyDetailsRepository) {}

  public getSnapshot = (houseId: string): Promise<PropertyDetailsSnapshot> => this.repository.getSnapshot(houseId);
  public restartGateway = (houseId: string) => this.repository.restartGateway(houseId);
  public runDiagnostics = (houseId: string, deviceInstanceId?: string) => this.repository.runDiagnostics(houseId, deviceInstanceId);
}
