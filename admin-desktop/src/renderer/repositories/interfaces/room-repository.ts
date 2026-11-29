import type { HouseId, Room, RoomId, RoomType } from '../../types/domain';
import type { PageResult, SearchRequest } from './common';

export type RoomListRequest = SearchRequest & {
  readonly houseId: HouseId;
  readonly type?: RoomType;
};

export type CreateRoomInput = Omit<Room, 'id' | 'createdAt' | 'updatedAt'>;
export type UpdateRoomInput = Partial<Omit<CreateRoomInput, 'houseId'>> & { readonly houseId?: HouseId };

export interface RoomRepository {
  list(request: RoomListRequest): Promise<PageResult<Room>>;
  getById(roomId: RoomId): Promise<Room>;
  create(input: CreateRoomInput): Promise<Room>;
  update(roomId: RoomId, input: UpdateRoomInput): Promise<Room>;
  delete(roomId: RoomId, houseId: HouseId): Promise<void>;
}
