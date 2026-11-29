/**
 * CASAHOST Owner Mobile — M6-R2 Schedules Unit Tests
 * 
 * Verifies:
 * - Human recurrence formatting (ONCE, DAILY, WEEKDAYS, WEEKENDS, CUSTOM_DAYS)
 * - Local time 12-hour AM/PM formatting
 * - Server-authoritative nextRunAt formatting
 * - Property-scoped query keys isolation
 * - Schedule API service contracts
 * - Realtime coordinator event handling (SCHEDULE_CHANGED & SCHEDULE_RUN_CHANGED)
 */

import { QueryClient } from '@tanstack/react-query';
import {
  formatLocalTime,
  formatNextRun,
  formatRecurrence,
  formatScheduleTiming,
} from '../screens/schedules/ScheduleScreen';
import { scheduleKeys } from '../state/schedule-keys';
import { scheduleService } from '../services/schedule-service';
import { apiClient } from '../api/client';
import { ScheduleSummaryDto } from '../types/schedule';
import { ownerRealtime } from '../realtime/owner-realtime';
import {
  getScheduleToggleErrorFeedback,
  scheduleNeedsFutureTimeBeforeEnable,
} from '../screens/schedules/scheduleEnablement';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const mockGet = apiClient.get as jest.Mock;
const mockPut = apiClient.put as jest.Mock;
const mockDelete = apiClient.delete as jest.Mock;

describe('M6-R2 Schedules Logic & Contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Human Recurrence & Time Formatting', () => {
    it('formats local time string into 12-hour format with AM/PM', () => {
      expect(formatLocalTime('07:30:00')).toBe('7:30 AM');
      expect(formatLocalTime('11:00:00')).toBe('11:00 AM');
      expect(formatLocalTime('12:00:00')).toBe('12:00 PM');
      expect(formatLocalTime('18:45:00')).toBe('6:45 PM');
      expect(formatLocalTime('23:15:00')).toBe('11:15 PM');
      expect(formatLocalTime('00:05:00')).toBe('12:05 AM');
    });

    it('formats recurrence types correctly', () => {
      expect(formatRecurrence('DAILY')).toBe('Every day');
      expect(formatRecurrence('WEEKDAYS')).toBe('Weekdays');
      expect(formatRecurrence('WEEKENDS')).toBe('Weekends');
      expect(
        formatRecurrence('CUSTOM_DAYS', ['MONDAY', 'WEDNESDAY', 'FRIDAY'])
      ).toBe('Mon, Wed, Fri');
      expect(
        formatRecurrence('CUSTOM_DAYS', ['SUNDAY', 'TUESDAY'])
      ).toBe('Tue, Sun');
      expect(formatRecurrence('ONCE', [], '2026-09-20')).toBe('Once · Sep 20');
    });

    it('combines recurrence and time into natural display string', () => {
      const mockSchedule: ScheduleSummaryDto = {
        id: 1,
        propertyId: 10,
        sceneId: 2,
        name: 'Morning Wakeup',
        enabled: true,
        timezone: 'UTC',
        recurrenceType: 'WEEKDAYS',
        localTime: '07:30:00',
        startDate: '2026-09-01',
        version: 1,
      };
      expect(formatScheduleTiming(mockSchedule)).toBe('Weekdays · 7:30 AM');

      const dailySchedule: ScheduleSummaryDto = {
        ...mockSchedule,
        recurrenceType: 'DAILY',
        localTime: '23:00:00',
      };
      expect(formatScheduleTiming(dailySchedule)).toBe('Every day · 11:00 PM');
    });

    it('formats server-authoritative nextRunAt into human-friendly language', () => {
      expect(formatNextRun(null, true)).toBe('No upcoming run');
      expect(formatNextRun(undefined, true)).toBe('No upcoming run');
      expect(formatNextRun('2026-09-12T07:30:00Z', false)).toBe('Disabled');

      const now = new Date();
      const todayRun = new Date(now);
      todayRun.setHours(15, 30, 0, 0);
      expect(formatNextRun(todayRun.toISOString(), true)).toBe('Next: Today · 3:30 PM');

      const tomorrowRun = new Date(now);
      tomorrowRun.setDate(tomorrowRun.getDate() + 1);
      tomorrowRun.setHours(9, 0, 0, 0);
      expect(formatNextRun(tomorrowRun.toISOString(), true)).toBe('Next: Tomorrow · 9:00 AM');
    });

    it('recognizes a one-time schedule whose local time has already passed', () => {
      const schedule: ScheduleSummaryDto = {
        id: 2,
        propertyId: 4,
        sceneId: 2,
        name: 'Past appointment',
        enabled: false,
        timezone: 'UTC',
        recurrenceType: 'ONCE',
        localTime: '08:00:00',
        startDate: '2026-09-12',
        nextRunAt: null,
        version: 1,
      };

      expect(scheduleNeedsFutureTimeBeforeEnable(schedule, new Date('2026-09-12T12:00:00Z'))).toBe(true);
    });

    it('recognizes a recurring schedule with no remaining matching day', () => {
      const schedule: ScheduleSummaryDto = {
        id: 3,
        propertyId: 4,
        sceneId: 2,
        name: 'Weekday close',
        enabled: false,
        timezone: 'UTC',
        recurrenceType: 'WEEKDAYS',
        localTime: '08:00:00',
        startDate: '2026-09-01',
        endDate: '2026-09-12',
        daysOfWeek: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
        nextRunAt: null,
        version: 1,
      };

      // 2026-09-12 is a Saturday, so the final weekday occurrence is already gone.
      expect(scheduleNeedsFutureTimeBeforeEnable(schedule, new Date('2026-09-12T12:00:00Z'))).toBe(true);
    });

    it('keeps a bounded recurring schedule resumable when a future day remains', () => {
      const schedule: ScheduleSummaryDto = {
        id: 4,
        propertyId: 4,
        sceneId: 2,
        name: 'Weekend cinema',
        enabled: false,
        timezone: 'UTC',
        recurrenceType: 'WEEKENDS',
        localTime: '21:00:00',
        startDate: '2026-09-01',
        endDate: '2026-09-13',
        daysOfWeek: ['SATURDAY', 'SUNDAY'],
        nextRunAt: null,
        version: 1,
      };

      expect(scheduleNeedsFutureTimeBeforeEnable(schedule, new Date('2026-09-12T12:00:00Z'))).toBe(false);
    });

    it('gives an actionable message when the server rejects a past one-time schedule', () => {
      const feedback = getScheduleToggleErrorFeedback({
        details: { code: 'SCHEDULE_ONCE_IN_PAST' },
      });

      expect(feedback.type).toBe('info');
      expect(feedback.title).toBe('Choose a future time');
      expect(feedback.subtitle).toContain('Edit its time');
      expect(feedback.subtitle).not.toContain('current setting was kept');
    });

    it('does not use the misleading kept-setting message for a generic update failure', () => {
      const feedback = getScheduleToggleErrorFeedback(new Error('request failed'));

      expect(feedback.type).toBe('error');
      expect(feedback.title).toBe('Couldn’t change schedule');
      expect(feedback.subtitle).toBe('Please try again.');
      expect(feedback.subtitle).not.toContain('current setting was kept');
    });
  });

  describe('Property Query Key Isolation', () => {
    it('isolates schedule query keys by propertyId', () => {
      expect(scheduleKeys.byProperty(1)).not.toEqual(scheduleKeys.byProperty(2));
      expect(scheduleKeys.detail(1, 10)).not.toEqual(scheduleKeys.detail(2, 10));
      expect(scheduleKeys.runs(1, 10)).not.toEqual(scheduleKeys.runs(2, 10));
    });
  });

  describe('Schedule API Service', () => {
    it('calls GET /api/owner/schedules with propertyId and enabled filter', async () => {
      mockGet.mockResolvedValueOnce([
        { id: 1, propertyId: 4, name: 'Evening Lights' },
      ]);

      const result = await scheduleService.getSchedulesForProperty(4, true);
      expect(mockGet).toHaveBeenCalledWith('/api/owner/schedules', {
        params: { propertyId: 4, enabled: true },
      });
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Evening Lights');
    });

    it('rejects schedule if propertyId does not match (defense in depth)', async () => {
      mockGet.mockResolvedValueOnce([
        { id: 1, propertyId: 99, name: 'Wrong Property Schedule' },
      ]);

      await expect(scheduleService.getSchedulesForProperty(4)).rejects.toThrow(
        'The selected schedule is not available for this property.'
      );
    });

    it('calls PUT /api/owner/schedules/{id} with full versioned update payload', async () => {
      const payload = {
        propertyId: 4,
        sceneId: 2,
        name: 'Updated Schedule',
        enabled: false,
        timezone: 'UTC',
        recurrenceType: 'DAILY' as const,
        localTime: '08:00:00',
        startDate: '2026-09-01',
        version: 2,
      };
      mockPut.mockResolvedValueOnce({ id: 1, ...payload });

      const updated = await scheduleService.updateSchedule(1, payload);
      expect(mockPut).toHaveBeenCalledWith('/api/owner/schedules/1', payload);
      expect(updated.name).toBe('Updated Schedule');
    });

    it('calls DELETE /api/owner/schedules/{id}', async () => {
      mockDelete.mockResolvedValueOnce(undefined);
      await scheduleService.deleteSchedule(5);
      expect(mockDelete).toHaveBeenCalledWith('/api/owner/schedules/5');
    });

    it('calls GET /api/owner/schedule-runs with parameters', async () => {
      mockGet.mockResolvedValueOnce({
        content: [{ id: 101, propertyId: 4, scheduleId: 1, status: 'SUCCESS' }],
        totalElements: 1,
      });

      const runs = await scheduleService.getRunsForProperty(4, { scheduleId: 1, limit: 10 });
      expect(mockGet).toHaveBeenCalledWith('/api/owner/schedule-runs', {
        params: { propertyId: 4, scheduleId: 1, page: 0, limit: 10 },
      });
      expect(runs.content).toHaveLength(1);
    });
  });

  describe('Realtime Coordinator Schedule Events', () => {
    let queryClient: QueryClient;

    beforeEach(() => {
      queryClient = new QueryClient();
      ownerRealtime.attachQueryClient(queryClient);
    });

    it('patches query cache on SCHEDULE_CHANGED realtime event', () => {
      const initialSchedules: ScheduleSummaryDto[] = [
        {
          id: 10,
          propertyId: 4,
          sceneId: 1,
          name: 'Old Name',
          enabled: false,
          timezone: 'UTC',
          recurrenceType: 'DAILY',
          localTime: '07:00:00',
          startDate: '2026-09-01',
          version: 1,
        },
      ];
      queryClient.setQueryData(scheduleKeys.byProperty(4), initialSchedules);

      // Trigger realtime handler via private coordinator method invocation
      (ownerRealtime as any).handleScheduleChangedEvent({
        event: 'SCHEDULE_CHANGED',
        data: {
          scheduleId: 10,
          propertyId: 4,
          name: 'New Realtime Name',
          enabled: true,
          version: 2,
          nextRunAt: '2026-09-12T07:00:00Z',
        },
        timestamp: new Date().toISOString(),
      });

      const cached = queryClient.getQueryData<ScheduleSummaryDto[]>(scheduleKeys.byProperty(4));
      expect(cached).toBeDefined();
      expect(cached![0].name).toBe('New Realtime Name');
      expect(cached![0].enabled).toBe(true);
      expect(cached![0].version).toBe(2);
      expect(cached![0].nextRunAt).toBe('2026-09-12T07:00:00Z');
    });

    it('does not pass a schedule detail object to the list cache updater', () => {
      const schedule: ScheduleSummaryDto = {
        id: 10,
        propertyId: 4,
        sceneId: 1,
        name: 'Morning schedule',
        enabled: false,
        timezone: 'UTC',
        recurrenceType: 'DAILY',
        localTime: '07:00:00',
        startDate: '2026-09-01',
        version: 1,
      };
      queryClient.setQueryData(scheduleKeys.byProperty(4), [schedule]);
      queryClient.setQueryData(scheduleKeys.detail(4, 10), schedule);

      expect(() =>
        (ownerRealtime as any).handleScheduleChangedEvent({
          event: 'SCHEDULE_CHANGED',
          data: {
            scheduleId: 10,
            propertyId: 4,
            enabled: true,
            version: 2,
          },
          timestamp: new Date().toISOString(),
        })
      ).not.toThrow();

      expect(queryClient.getQueryData<ScheduleSummaryDto[]>(scheduleKeys.byProperty(4))?.[0].enabled)
        .toBe(true);
      expect(queryClient.getQueryData<ScheduleSummaryDto>(scheduleKeys.detail(4, 10))?.enabled)
        .toBe(true);
    });

    it('removes schedule from cache on SCHEDULE_CHANGED when archivedAt is present', () => {
      const initialSchedules: ScheduleSummaryDto[] = [
        {
          id: 10,
          propertyId: 4,
          sceneId: 1,
          name: 'To be archived',
          enabled: true,
          timezone: 'UTC',
          recurrenceType: 'DAILY',
          localTime: '07:00:00',
          startDate: '2026-09-01',
          version: 1,
        },
      ];
      queryClient.setQueryData(scheduleKeys.byProperty(4), initialSchedules);

      (ownerRealtime as any).handleScheduleChangedEvent({
        event: 'SCHEDULE_CHANGED',
        data: {
          scheduleId: 10,
          propertyId: 4,
          archivedAt: '2026-09-11T18:00:00Z',
        },
        timestamp: new Date().toISOString(),
      });

      const cached = queryClient.getQueryData<ScheduleSummaryDto[]>(scheduleKeys.byProperty(4));
      expect(cached).toHaveLength(0);
    });
  });
});
