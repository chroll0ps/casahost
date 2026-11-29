import { IHouseRepository } from "@/lib/repositories/interfaces";
import { House } from "@/types/domain";
const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const MOCK_HOUSES: House[] = [
  {
    id: 'house-1',
    tenantId: 'tenant-1',
    ownerId: 'usr_1',
    name: "Villa d'Anfa",
    address: 'Casablanca, Morocco',
    imageUrl: '/images/villa-hero.png',
    status: 'active',
    rooms: ['room-1', 'room-2', 'room-3'],
    stats: {
      energyToday: 18.7,
      securityStatus: 'Armed Away',
      devicesTotal: 52,
      devicesOnline: 48,
      roomsTotal: 8,
      bedrooms: 7,
      bathrooms: 8,
      floors: 3,
      builtArea: 520,
      plotSize: 1250,
      yearBuilt: 2021,
    }
  },
  {
    id: 'house-2',
    tenantId: 'tenant-1',
    ownerId: 'usr_1',
    name: 'Villa Palm Oasis',
    address: 'Marrakech, Morocco',
    imageUrl: '/images/villa-marrakech.png',
    status: 'active',
    rooms: [],
    stats: {
      energyToday: 16.2,
      securityStatus: 'Armed Home',
      devicesTotal: 42,
      devicesOnline: 42,
      roomsTotal: 6,
    }
  },
  {
    id: 'house-3',
    tenantId: 'tenant-1',
    ownerId: 'usr_1',
    name: 'Ocean View Villa',
    address: 'Malibu, California, USA',
    imageUrl: '/images/villa-malibu.png',
    status: 'active',
    rooms: [],
    stats: {
      energyToday: 21.4,
      securityStatus: 'Armed Away',
      devicesTotal: 36,
      devicesOnline: 36,
      roomsTotal: 7,
    }
  },
  {
    id: 'house-4',
    tenantId: 'tenant-1',
    ownerId: 'usr_1',
    name: 'Azure Retreat',
    address: 'Tulum, Mexico',
    imageUrl: '/images/villa-tulum.png',
    status: 'active',
    rooms: [],
    stats: {
      energyToday: 13.8,
      securityStatus: 'Armed Home',
      devicesTotal: 28,
      devicesOnline: 28,
      roomsTotal: 5,
    }
  },
  {
    id: 'house-5',
    tenantId: 'tenant-1',
    ownerId: 'usr_1',
    name: 'Hillside Mansion',
    address: 'Barcelona, Spain',
    imageUrl: '/images/villa-hero.png',
    status: 'inactive',
    rooms: [],
    stats: {
      energyToday: 0,
      securityStatus: 'Disarmed',
      devicesTotal: 30,
      devicesOnline: 30,
      roomsTotal: 9,
    }
  },
  {
    id: 'house-6',
    tenantId: 'tenant-1',
    ownerId: 'usr_1',
    name: 'Sunset Villa',
    address: 'Ibiza, Spain',
    imageUrl: '/images/villa-hero.png',
    status: 'active',
    rooms: [],
    stats: {
      energyToday: 17.1,
      securityStatus: 'Armed Away',
      devicesTotal: 33,
      devicesOnline: 33,
      roomsTotal: 6,
    }
  }
];

export class MockHouseRepository implements IHouseRepository {
  async getHousesByOwnerId(ownerId: string): Promise<House[]> {
    await delay(300);
    return MOCK_HOUSES.filter(h => h.ownerId === ownerId);
  }

  async getHouseById(id: string): Promise<House> {
    await delay(300);
    const house = MOCK_HOUSES.find(h => h.id === id);
    if (!house) throw new Error("House not found");
    return house;
  }
}
