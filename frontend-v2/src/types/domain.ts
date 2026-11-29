import { z } from "zod";
import {
  UserSchema,
  DeviceSchema,
  RoomSchema,
  HouseSchema,
  AlertSchema,
  GuestAccessGrantSchema,
  GuestRoomAccessSchema,
  GuestDeviceAccessSchema,
} from "@/schemas/domain";

export type User = z.infer<typeof UserSchema>;
export type Device = z.infer<typeof DeviceSchema>;
export type Room = z.infer<typeof RoomSchema>;

export type House = {
  id: string;
  tenantId?: string;
  ownerId?: string;
  name: string;
  address: string;
  imageUrl?: string;
  timezone?: string;
  status: 'active' | 'maintenance' | 'inactive';
  rooms: string[];
  stats?: {
    energyToday: number;
    securityStatus: 'Armed Away' | 'Armed Home' | 'Disarmed' | 'Offline';
    devicesTotal: number;
    devicesOnline: number;
    roomsTotal: number;
    bedrooms?: number;
    bathrooms?: number;
    floors?: number;
    builtArea?: number;
    plotSize?: number;
    yearBuilt?: number;
  };
};

export type Alert = z.infer<typeof AlertSchema>;

export type GuestAccessGrant = z.infer<typeof GuestAccessGrantSchema>;
export type GuestRoomAccess = z.infer<typeof GuestRoomAccessSchema>;
export type GuestDeviceAccess = z.infer<typeof GuestDeviceAccessSchema>;
export type GuestAccessMethod = GuestAccessGrant["accessMethod"];
export type GuestAccessStatus = GuestAccessGrant["status"];
