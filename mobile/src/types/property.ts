/**
 * CASAHOST Owner Mobile — Property Domain Types
 * 
 * Strict reflection of Spring Boot:
 * com.casahost.backend.properties.dto.OwnerPropertyResponse
 */

export type PropertyType = 'VILLA' | 'APARTMENT' | 'CHALET' | 'PENTHOUSE' | 'OTHER';

export type PropertyStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | 'MAINTENANCE';

export interface OwnerPropertyDto {
  id: number;
  name: string;
  type?: PropertyType;
  address?: string;
  city?: string;
  country?: string;
  timezone?: string;
  photoUrl?: string | null;
  status: PropertyStatus;
  createdAt?: string;
  updatedAt?: string;
}
