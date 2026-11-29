import { extractApiArray, extractApiData, apiFetch } from '@/lib/api/client';
import { House } from '@/types/domain';
import { IHouseRepository } from '../interfaces';

type OwnerPropertyDto = {
  id: number | string;
  name: string;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  photoUrl?: string | null;
  timezone?: string | null;
  status?: string | null;
};

function toHouse(dto: OwnerPropertyDto): House {
  const status = (dto.status ?? '').toUpperCase();
  return {
    id: String(dto.id),
    name: dto.name,
    address: [dto.address, dto.city, dto.country].filter(Boolean).join(', '),
    ...(dto.photoUrl ? { imageUrl: dto.photoUrl } : {}),
    ...(dto.timezone ? { timezone: dto.timezone } : {}),
    status: status === 'MAINTENANCE' ? 'maintenance' : status === 'INACTIVE' ? 'inactive' : 'active',
    rooms: [],
  };
}

export class ApiHouseRepository implements IHouseRepository {
  async getHousesByOwnerId(_ownerId: string): Promise<House[]> {
    return extractApiArray<OwnerPropertyDto>(await apiFetch('/api/owner/properties')).map(toHouse);
  }

  async getHouseById(id: string): Promise<House> {
    return toHouse(extractApiData<OwnerPropertyDto>(await apiFetch(`/api/owner/properties/${encodeURIComponent(id)}`)));
  }
}
