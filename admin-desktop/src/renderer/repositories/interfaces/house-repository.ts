import type { House, HouseId, HouseStatus, PostalAddress } from '../../types/domain';
import type { PageResult, SearchRequest } from './common';

export type HouseListRequest = SearchRequest & {
  readonly status?: HouseStatus;
  readonly city?: string;
};

export type CreateHouseInput = {
  readonly code: string;
  readonly name: string;
  readonly address: PostalAddress;
  readonly heroAssetId?: string;
};

export type UpdateHouseInput = Partial<Omit<CreateHouseInput, 'code'>> & {
  readonly status?: HouseStatus;
};

export interface HouseRepository {
  list(request: HouseListRequest): Promise<PageResult<House>>;
  getById(houseId: HouseId): Promise<House>;
  create(input: CreateHouseInput): Promise<House>;
  update(houseId: HouseId, input: UpdateHouseInput): Promise<House>;
}

