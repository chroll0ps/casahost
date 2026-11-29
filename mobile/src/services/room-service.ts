/**
 * CASAHOST Owner Mobile — Room API Service
 * 
 * Direct typed client for Spring Boot OwnerRoomController.
 * Strict endpoints:
 * - GET /api/owner/properties/{propertyId}/rooms
 * - GET /api/owner/rooms/{roomId}
 */

import { apiClient } from '../api/client';
import { OwnerRoomDto } from '../types/room';

export class RoomService {
  async getRoomsForProperty(propertyId: number): Promise<OwnerRoomDto[]> {
    return await apiClient.get<OwnerRoomDto[]>(`/api/owner/properties/${propertyId}/rooms`);
  }

  async getRoomById(roomId: number): Promise<OwnerRoomDto> {
    return await apiClient.get<OwnerRoomDto>(`/api/owner/rooms/${roomId}`);
  }
}

export const roomService = new RoomService();

