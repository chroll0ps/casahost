import { z } from "zod";

// Base schemas
export const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  phone: z.string().optional(),
  // Note: Owner Web user roles only reflect broad memberships, not admin.
  role: z.enum(["owner", "guest", "admin", "property_manager", "authorized_member"]), 
  avatarUrl: z.string().url().optional(),
  tenantId: z.string().optional(),
  tenantName: z.string().optional(),
  tenants: z.array(z.object({
    id: z.string().optional(),
    name: z.string().optional(),
    role: z.string().optional(),
    status: z.string().optional(),
  })).optional(),
});

export const DeviceSchema = z.object({
  id: z.string(),
  deviceKey: z.string().optional(),
  name: z.string(),
  type: z.enum(["smart_lock", "hvac", "lighting", "sensor", "gateway", "curtain"]),
  roomId: z.string(),
  roomName: z.string().optional(),
  propertyId: z.string().optional(),
  propertyName: z.string().optional(),
  configurationStatus: z.string().optional(),
  status: z.enum(["online", "offline", "error"]),
  batteryLevel: z.number().min(0).max(100).optional(),
  properties: z.record(z.unknown()), // Dynamic properties based on type
  
  // Explicit capability limits and authorization properties
  capabilities: z.array(z.string()).optional(), // List of supported commands
  permissions: z.object({
    canView: z.boolean(),
    canControl: z.boolean(),
    allowedCommands: z.array(z.string())
  }).optional()
});

export const RoomSchema = z.object({
  id: z.string(),
  houseId: z.string(),
  name: z.string(),
  type: z.enum(["bedroom", "living_room", "kitchen", "bathroom", "exterior", "other"]),
  imageUrl: z.string().optional(),
  devices: z.array(z.string()), // array of device IDs
});

export const HouseSchema = z.object({
  id: z.string(),
  tenantId: z.string().optional(),
  ownerId: z.string(),
  name: z.string(),
  address: z.string(),
  imageUrl: z.string().url().optional(),
  status: z.enum(["active", "maintenance", "inactive"]),
  rooms: z.array(z.string()), // array of room IDs
  stats: z.object({
    energyToday: z.number(),
    securityStatus: z.enum(["Armed Away", "Armed Home", "Disarmed", "Offline"]),
    devicesTotal: z.number(),
    devicesOnline: z.number(),
    roomsTotal: z.number(),
    bedrooms: z.number().optional(),
    bathrooms: z.number().optional(),
    floors: z.number().optional(),
    builtArea: z.number().optional(),
    plotSize: z.number().optional(),
    yearBuilt: z.number().optional(),
  }).optional(),
});

export const AlertSchema = z.object({
  id: z.string(),
  houseId: z.string(),
  deviceId: z.string().optional(),
  type: z.enum(["info", "warning", "critical"]),
  message: z.string(),
  timestamp: z.string().datetime(),
  isRead: z.boolean().default(false),
});

export const GuestDeviceAccessSchema = z.object({
  deviceId: z.string(),
  allowedCommands: z.array(z.string()),
});

export const GuestRoomAccessSchema = z.object({
  roomId: z.string(),
  devicePermissions: z.array(GuestDeviceAccessSchema),
});

export const GuestAccessGrantSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  propertyId: z.string(),
  guestName: z.string(),
  validFrom: z.string().datetime(),
  validUntil: z.string().datetime(),
  status: z.enum(["SCHEDULED", "ACTIVE", "EXPIRED", "REVOKED"]),
  accessMethod: z.enum(["QR_CODE", "PIN", "QR_AND_PIN"]),
  roomScopes: z.array(GuestRoomAccessSchema),
  entrancePermissions: z.array(z.string()),
  createdByUserId: z.string(),
});
