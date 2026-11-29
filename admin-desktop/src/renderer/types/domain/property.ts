import type { ContractId, EntityTimestamps, HouseId, PostalAddress, RoomId } from './shared';
import type { GeoCoordinates } from './shared';

export const ROOM_TYPES = [
  'MASTER_SUITE',
  'BEDROOM',
  'BATHROOM',
  'KITCHEN',
  'GRAND_SALON',
  'DINING_ROOM',
  'OFFICE',
  'POOL_TERRACE',
  'GARAGE',
  'GUEST_SUITE',
  'ENTRANCE',
  'GARDEN',
  'STAFF_ROOM',
  'OTHER',
] as const;

export type RoomType = (typeof ROOM_TYPES)[number];
export type HouseStatus = 'DRAFT' | 'IN_SETUP' | 'PENDING_ACTIVATION' | 'LIVE' | 'SUSPENDED';
export type RoomStatus = 'PLANNED' | 'ACTIVE' | 'INACTIVE';

export type House = EntityTimestamps & {
  readonly id: HouseId;
  readonly code: string;
  readonly name: string;
  readonly status: HouseStatus;
  readonly address: PostalAddress;
  readonly coordinates?: GeoCoordinates;
  readonly heroAssetId?: string;
  readonly activeContractId?: ContractId;
};

export type Room = EntityTimestamps & {
  readonly id: RoomId;
  readonly houseId: HouseId;
  readonly name: string;
  readonly type: RoomType;
  readonly status: RoomStatus;
  readonly floor?: string;
  readonly zone?: string;
  readonly areaSquareMeters?: number;
  readonly imageAssetId?: string;
};

