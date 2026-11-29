/**
 * CASAHOST Owner Mobile — Property API Service
 * 
 * Direct typed client for Spring Boot OwnerPropertyController.
 * Strict endpoints:
 * - GET /api/owner/properties
 * - GET /api/owner/properties/{id}
 */

import { apiClient } from '../api/client';
import { OwnerPropertyDto } from '../types/property';

export class PropertyService {
  async getProperties(): Promise<OwnerPropertyDto[]> {
    return await apiClient.get<OwnerPropertyDto[]>('/api/owner/properties');
  }

  async getPropertyById(id: number): Promise<OwnerPropertyDto> {
    return await apiClient.get<OwnerPropertyDto>(`/api/owner/properties/${id}`);
  }
}

export const propertyService = new PropertyService();

