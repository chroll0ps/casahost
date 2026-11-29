/**
 * CASAHOST Owner Mobile — property activity API service.
 *
 * Activity stays behind the service boundary so the dashboard remains
 * independent from the Spring Boot response envelope.
 */

import { apiClient } from '../api/client';
import { OwnerActivityEvent } from '../types/event';

interface ApiEnvelope<T> {
  data?: T;
}

function unwrapEvents(response: OwnerActivityEvent[] | ApiEnvelope<OwnerActivityEvent[]>): OwnerActivityEvent[] {
  if (Array.isArray(response)) return response;
  return Array.isArray(response.data) ? response.data : [];
}

export class EventService {
  async getRecentEventsForProperty(propertyId: number): Promise<OwnerActivityEvent[]> {
    const response = await apiClient.get<OwnerActivityEvent[] | ApiEnvelope<OwnerActivityEvent[]>>(
      `/api/events/housing/${propertyId}/recent`
    );
    return unwrapEvents(response);
  }
}

export const eventService = new EventService();

