/**
 * CASAHOST Owner Mobile — M6-R2 Schedule API Service
 * 
 * Communicates strictly with the Spring Boot Owner Schedule REST APIs:
 * - GET    /api/owner/schedules
 * - GET    /api/owner/schedules/{id}
 * - POST   /api/owner/schedules
 * - PUT    /api/owner/schedules/{id}
 * - DELETE /api/owner/schedules/{id}
 * - GET    /api/owner/schedule-runs
 * - GET    /api/owner/schedule-runs/{id}
 */

import { apiClient } from '../api/client';
import {
  CreateScheduleRequest,
  ScheduleDetailDto,
  ScheduleRunDto,
  ScheduleRunPage,
  ScheduleSummaryDto,
  UpdateScheduleRequest,
} from '../types/schedule';

function assertProperty<T extends { propertyId: number }>(
  value: T,
  propertyId: number,
  message: string
): T {
  if (value.propertyId !== propertyId) throw new Error(message);
  return value;
}

export class ScheduleService {
  /**
   * List schedules visible to the current owner for the selected property.
   * Respects exact backend query parameters: propertyId, enabled.
   */
  async getSchedulesForProperty(
    propertyId: number,
    enabled?: boolean
  ): Promise<ScheduleSummaryDto[]> {
    const schedules = await apiClient.get<ScheduleSummaryDto[]>('/api/owner/schedules', {
      params: {
        propertyId,
        ...(enabled !== undefined ? { enabled } : {}),
      },
    });
    return schedules.map((schedule) =>
      assertProperty(
        schedule,
        propertyId,
        'The selected schedule is not available for this property.'
      )
    );
  }

  /**
   * Get authorized schedule detail for the selected property.
   */
  async getScheduleForProperty(
    propertyId: number,
    scheduleId: number
  ): Promise<ScheduleDetailDto> {
    const schedule = await apiClient.get<ScheduleDetailDto>(`/api/owner/schedules/${scheduleId}`);
    return assertProperty(
      schedule,
      propertyId,
      'The selected schedule is not available for this property.'
    );
  }

  /**
   * Replace a schedule definition using optimistic locking (version).
   */
  async updateSchedule(
    scheduleId: number,
    request: UpdateScheduleRequest
  ): Promise<ScheduleDetailDto> {
    const updated = await apiClient.put<ScheduleDetailDto>(
      `/api/owner/schedules/${scheduleId}`,
      request
    );
    return assertProperty(
      updated,
      request.propertyId,
      'The updated schedule is not available for this property.'
    );
  }

  /**
   * Create a schedule definition.
   */
  async createSchedule(request: CreateScheduleRequest): Promise<ScheduleDetailDto> {
    const created = await apiClient.post<ScheduleDetailDto>('/api/owner/schedules', request);
    return assertProperty(
      created,
      request.propertyId,
      'The created schedule is not available for this property.'
    );
  }

  /**
   * Skip the upcoming planned occurrence for a schedule.
   */
  async skipSchedule(scheduleId: number): Promise<ScheduleDetailDto> {
    return apiClient.post<ScheduleDetailDto>(`/api/owner/schedules/${scheduleId}/skip`);
  }

  /**
   * Archive / delete a schedule definition.
   */
  async deleteSchedule(scheduleId: number): Promise<void> {
    await apiClient.delete(`/api/owner/schedules/${scheduleId}`);
  }

  /**
   * List durable schedule occurrence history.
   * Respects exact backend query parameters: propertyId, scheduleId, status, from, to, page, limit.
   */
  async getRunsForProperty(
    propertyId: number,
    params: {
      scheduleId?: number;
      status?: string;
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
    } = {}
  ): Promise<ScheduleRunPage> {
    const page = await apiClient.get<ScheduleRunPage>('/api/owner/schedule-runs', {
      params: {
        propertyId,
        ...(params.scheduleId ? { scheduleId: params.scheduleId } : {}),
        ...(params.status ? { status: params.status } : {}),
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
        page: params.page ?? 0,
        limit: params.limit ?? 20,
      },
    });
    page.content.forEach((run) =>
      assertProperty(
        run,
        propertyId,
        'The selected schedule run is not available for this property.'
      )
    );
    return page;
  }

  /**
   * Get an authorized schedule run occurrence by id.
   */
  async getRunById(propertyId: number, runId: number): Promise<ScheduleRunDto> {
    const run = await apiClient.get<ScheduleRunDto>(`/api/owner/schedule-runs/${runId}`);
    return assertProperty(
      run,
      propertyId,
      'The selected schedule run is not available for this property.'
    );
  }
}

export const scheduleService = new ScheduleService();
