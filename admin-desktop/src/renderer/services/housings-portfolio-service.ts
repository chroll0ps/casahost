import type { HousingsPortfolioRepository, HousingsPortfolioSnapshot } from '../repositories/interfaces';

export class HousingsPortfolioService {
  public constructor(private readonly repository: HousingsPortfolioRepository) {}

  public getSnapshot = (): Promise<HousingsPortfolioSnapshot> => this.repository.getSnapshot();

  public updateProperty = (id: string, data: { name?: string; city?: string; country?: string; address?: string; type?: string }): Promise<void> =>
    this.repository.updateProperty ? this.repository.updateProperty(id, data) : Promise.resolve();

  public archiveProperty = (id: string): Promise<void> =>
    this.repository.archiveProperty ? this.repository.archiveProperty(id) : Promise.resolve();

  public deleteProperty = (id: string): Promise<void> =>
    this.repository.deleteProperty ? this.repository.deleteProperty(id) : Promise.resolve();
}
