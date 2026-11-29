import { IRoomRepository } from "@/lib/repositories/interfaces";
import { Room } from "@/types/domain";

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const MOCK_ROOMS: Room[] = [
  {
    id: 'room-1',
    houseId: 'house-1',
    name: 'Living Room',
    type: 'living_room',
    devices: ['dev-1', 'dev-2', 'dev-3', 'dev-4', 'dev-5'],
    imageUrl: '/images/room-living.png',
  },
  {
    id: 'room-2',
    houseId: 'house-1',
    name: 'Master Bedroom',
    type: 'bedroom',
    devices: ['dev-6', 'dev-7'],
    imageUrl: '/images/room-living.png',
  },
  {
    id: 'room-3',
    houseId: 'house-1',
    name: 'Kitchen',
    type: 'kitchen',
    devices: [],
    imageUrl: '/images/room-living.png',
  },
  {
    id: 'room-4',
    houseId: 'house-1',
    name: 'Pool Area',
    type: 'exterior',
    devices: [],
    imageUrl: '/images/room-living.png',
  },
  {
    id: 'room-5',
    houseId: 'house-1',
    name: 'Office',
    type: 'living_room',
    devices: [],
    imageUrl: '/images/room-living.png',
  },
  {
    id: 'room-6',
    houseId: 'house-1',
    name: 'Guest Suite',
    type: 'bedroom',
    devices: [],
    imageUrl: '/images/room-living.png',
  }
];

export class MockRoomRepository implements IRoomRepository {
  async getRooms(): Promise<Room[]> {
    await delay(200);
    return MOCK_ROOMS;
  }

  async getRoomsByPropertyId(propertyId: string): Promise<Room[]> {
    await delay(200);
    return MOCK_ROOMS.filter(r => r.houseId === propertyId);
  }

  async getRoomsByHouseId(houseId: string): Promise<Room[]> {
    return this.getRoomsByPropertyId(houseId);
  }

  async getRoomById(id: string): Promise<Room> {
    await delay(200);
    const room = MOCK_ROOMS.find(r => r.id === id);
    if (!room) throw new Error("Room not found");
    return room;
  }
}
