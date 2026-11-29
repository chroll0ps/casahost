import { User, House, Room, Device, Alert } from "@/types/domain";

export const MOCK_USERS: User[] = [
  {
    id: "usr_1",
    name: "Anas Benjelloun",
    email: "anas@example.com",
    role: "owner",
    avatarUrl: "https://i.pravatar.cc/150?u=anas",
  },
];

export const MOCK_HOUSES: House[] = [
  {
    id: "house-1",
    tenantId: "tenant-1",
    ownerId: "user-1",
    name: "Villa Oceanic",
    address: "123 Coastal Drive",
    status: "active",
    rooms: ["rm_1", "rm_2"],
  },
];

export const MOCK_ROOMS: Room[] = [
  {
    id: "rm_1",
    houseId: "hse_1",
    name: "Master Suite",
    type: "bedroom",
    devices: ["dev_1", "dev_2"],
  },
  {
    id: "rm_2",
    houseId: "hse_1",
    name: "Living Room",
    type: "living_room",
    devices: ["dev_3"],
  },
];

export const MOCK_DEVICES: Device[] = [
  {
    id: "dev_1",
    name: "Master Bedroom Lock",
    type: "smart_lock",
    roomId: "rm_1",
    status: "online",
    batteryLevel: 85,
    properties: { locked: true },
  },
  {
    id: "dev_2",
    name: "Master AC",
    type: "hvac",
    roomId: "rm_1",
    status: "online",
    properties: { temperature: 22, mode: "cool" },
  },
  {
    id: "dev_3",
    name: "Living Room Lights",
    type: "lighting",
    roomId: "rm_2",
    status: "online",
    properties: { brightness: 100, color: "#ffffff" },
  },
];

export const MOCK_ALERTS: Alert[] = [];
