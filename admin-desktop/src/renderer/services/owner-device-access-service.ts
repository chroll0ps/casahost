import type { OwnerDeviceAccessRepository, SaveOwnerDeviceAccessInput } from '../repositories/interfaces';

export class OwnerDeviceAccessService {
  constructor(private readonly repository: OwnerDeviceAccessRepository) {}
  getWorkspace = (userId: string, houseId?: string) => this.repository.getWorkspace(userId, houseId);
  savePolicy = (userId: string, houseId: string, input: SaveOwnerDeviceAccessInput) => this.repository.savePolicy(userId, houseId, input);
}
