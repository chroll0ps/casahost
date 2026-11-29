import { extractApiArray, extractApiData, apiFetch } from '@/lib/api/client';
import { Room } from '@/types/domain';
import { IRoomRepository } from '../interfaces';

type OwnerRoomDto = { id: number | string; propertyId: number | string; name: string; type?: string | null };

function normalizeRoomType(rawType: string | null | undefined): Room['type'] {
  const value = (rawType ?? '').toLowerCase();
  if (value === 'bedroom' || value === 'living_room' || value === 'kitchen' || value === 'bathroom' || value === 'exterior') return value;
  return 'other';
}

function toRoom(dto: OwnerRoomDto): Room {
  return { id: String(dto.id), houseId: String(dto.propertyId), name: dto.name, type: normalizeRoomType(dto.type), devices: [] };
}

export class ApiRoomRepository implements IRoomRepository {
  async getRooms(): Promise<Room[]> {
    return extractApiArray<OwnerRoomDto>(await apiFetch('/api/owner/rooms')).map(toRoom);
  }

  async getRoomsByPropertyId(propertyId: string): Promise<Room[]> {
    return extractApiArray<OwnerRoomDto>(await apiFetch(`/api/owner/properties/${encodeURIComponent(propertyId)}/rooms`)).map(toRoom);
  }

  async getRoomsByHouseId(houseId: string): Promise<Room[]> { return this.getRoomsByPropertyId(houseId); }

  async getRoomById(id: string): Promise<Room> {
    return toRoom(extractApiData<OwnerRoomDto>(await apiFetch(`/api/owner/rooms/${encodeURIComponent(id)}`)));
  }
}
