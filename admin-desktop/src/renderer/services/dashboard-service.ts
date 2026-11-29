import type { DashboardRepository, DashboardSnapshot } from '../repositories/interfaces';

export class DashboardService {
  public constructor(private readonly repository: DashboardRepository) {}

  public getSnapshot = (): Promise<DashboardSnapshot> => this.repository.getSnapshot();
}
