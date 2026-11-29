/**
 * CASAHOST Owner Mobile — Room Domain Types
 * 
 * Strict reflection of Spring Boot:
 * com.casahost.backend.rooms.dto.OwnerRoomResponse
 */

export type RoomType =
  | 'LIVING_ROOM'
  | 'BEDROOM'
  | 'MASTER_BEDROOM'
  | 'KITCHEN'
  | 'BATHROOM'
  | 'OFFICE'
  | 'DINING_ROOM'
  | 'TERRACE'
  | 'CORRIDOR'
  | 'GARAGE'
  | 'OTHER';

export interface OwnerRoomDto {
  id: number;
  propertyId: number;
  name: string;
  type?: RoomType;
  createdAt?: string;
  updatedAt?: string;
}

