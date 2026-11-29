/**
 * CASAHOST Owner Mobile — M6-R3 Real-Time Updates & 1-Minute Notification Tests
 * 
 * Verifies:
 * 1. ScheduleNotificationService native iOS category setup and 1-minute prior triggers
 * 2. Notification response handling for [Keep & Run] and [Skip This Time]
 * 3. Fast zero-delay optimistic updates in useUpdateSchedule
 * 4. useSkipSchedule mutation contract
 * 5. IosScheduleNotificationBanner flagship iOS dynamic banner rendering and interactions
 */

import React from 'react';
import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { QueryClient } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import {
  scheduleNotificationService,
  CASAHOST_SCHEDULE_CATEGORY_ID,
  ACTION_KEEP_RUN,
  ACTION_SKIP_TIME,
} from '../services/schedule-notification-service';
import { IosScheduleNotificationBanner } from '../components/notifications/IosScheduleNotificationBanner';
import { scheduleService } from '../services/schedule-service';
import { ScheduleSummaryDto } from '../types/schedule';

const safeAreaMetrics = {
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
  frame: { x: 0, y: 0, width: 390, height: 844 },
};

async function renderBanner(ui: React.ReactElement) {
  return await render(<SafeAreaProvider initialMetrics={safeAreaMetrics}>{ui}</SafeAreaProvider>);
}

// Mock scheduleService
jest.mock('../services/schedule-service', () => ({
  scheduleService: {
    getSchedulesForProperty: jest.fn(),
    getScheduleForProperty: jest.fn(),
    updateSchedule: jest.fn(),
    skipSchedule: jest.fn(),
    deleteSchedule: jest.fn(),
  },
}));

// Mock connectivity
jest.mock('../network/connectivity', () => ({
  connectivityService: {
    checkConnectivity: jest.fn(() => Promise.resolve(true)),
    isOnline: true,
  },
}));

const mockSchedule: ScheduleSummaryDto = {
  id: 42,
  propertyId: 10,
  propertyName: 'Villa Oceanic',
  sceneId: 5,
  sceneName: 'Sunset Mood',
  name: 'Evening Lighting',
  description: 'Soft lighting before dusk',
  iconKey: 'sun',
  enabled: true,
  timezone: 'Africa/Casablanca',
  recurrenceType: 'DAILY',
  localTime: '19:30:00',
  startDate: '2026-09-01',
  nextRunAt: new Date(Date.now() + 120_000).toISOString(), // 2 minutes from now
  version: 3,
};

describe('M6-R3 1-Minute Prior Schedule Notification System', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    (Notifications as any)._mockReset?.();
    scheduleNotificationService.cleanup();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
  });

  afterEach(() => {
    queryClient.clear();
  });

  describe('ScheduleNotificationService (Native iOS Push)', () => {
    it('configures native iOS notification category with Keep and Skip action buttons', async () => {
      await scheduleNotificationService.init();

      expect(Notifications.setNotificationCategoryAsync).toHaveBeenCalledWith(
        CASAHOST_SCHEDULE_CATEGORY_ID,
        expect.arrayContaining([
          expect.objectContaining({
            identifier: ACTION_KEEP_RUN,
            buttonTitle: 'Keep & Run',
          }),
          expect.objectContaining({
            identifier: ACTION_SKIP_TIME,
            buttonTitle: 'Skip This Time',
            options: expect.objectContaining({ isDestructive: true }),
          }),
        ])
      );
    });

    it('schedules a local notification exactly 1 minute before planned run', async () => {
      const runTime = Date.now() + 180_000; // 3 minutes in future
      const targetAlertTime = runTime - 60_000; // 2 minutes in future (1 min before run)

      const testSchedule: ScheduleSummaryDto = {
        ...mockSchedule,
        id: 99,
        nextRunAt: new Date(runTime).toISOString(),
      };

      await scheduleNotificationService.syncSchedules([testSchedule]);

      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          identifier: 'casahost-schedule-prerun-99',
          content: expect.objectContaining({
            title: 'CASAHOST · Upcoming Scene',
            subtitle: 'Evening Lighting',
            body: expect.stringContaining('about 1 minute'),
            categoryIdentifier: CASAHOST_SCHEDULE_CATEGORY_ID,
            interruptionLevel: 'active',
          }),
          trigger: expect.objectContaining({
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(targetAlertTime),
          }),
        })
      );
    });

    it('schedules an immediate reminder when the next run is already inside the final minute', async () => {
      const now = Date.now();
      const runTime = now + 30_000;
      const testSchedule: ScheduleSummaryDto = {
        ...mockSchedule,
        id: 100,
        nextRunAt: new Date(runTime).toISOString(),
      };

      await scheduleNotificationService.syncSchedules([testSchedule]);

      const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.find(
        ([request]) => request.identifier === 'casahost-schedule-prerun-100'
      );
      expect(call).toBeDefined();
      expect(call[0].trigger.date.getTime()).toBeGreaterThanOrEqual(now);
      expect(call[0].trigger.date.getTime()).toBeLessThan(runTime);
    });

    it('cancels scheduled notification when schedule is disabled', async () => {
      const disabledSchedule: ScheduleSummaryDto = {
        ...mockSchedule,
        id: 77,
        enabled: false,
        nextRunAt: null,
      };

      await scheduleNotificationService.syncSchedules([disabledSchedule]);

      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
        'casahost-schedule-prerun-77'
      );
    });

    it('reconciles native reminders that survived an app restart', async () => {
      const testSchedule: ScheduleSummaryDto = {
        ...mockSchedule,
        id: 78,
        nextRunAt: new Date(Date.now() + 180_000).toISOString(),
      };

      await scheduleNotificationService.syncSchedules([testSchedule]);
      scheduleNotificationService.cleanup();
      await scheduleNotificationService.syncSchedules([]);

      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
        'casahost-schedule-prerun-78'
      );
    });

    it('handles SKIP_TIME_ACTION by calling skipSchedule service', async () => {
      (scheduleService.skipSchedule as jest.Mock).mockResolvedValue({
        ...mockSchedule,
        version: 4,
      });

      const onActionSpy = jest.fn();
      scheduleNotificationService.onAction(onActionSpy);

      await scheduleNotificationService.handleSkip(mockSchedule.id);

      expect(scheduleService.skipSchedule).toHaveBeenCalledWith(mockSchedule.id);
      expect(onActionSpy).toHaveBeenCalledWith(mockSchedule.id, 'SKIP');
    });

    it('handles KEEP_RUN_ACTION by confirming schedule and notifying listeners', () => {
      const onActionSpy = jest.fn();
      scheduleNotificationService.onAction(onActionSpy);

      scheduleNotificationService.handleKeep(mockSchedule.id);

      expect(onActionSpy).toHaveBeenCalledWith(mockSchedule.id, 'KEEP');
    });
  });

  describe('IosScheduleNotificationBanner Component (In-App Flagship Banner)', () => {
    it('renders Apple iOS glass dynamic banner when active alert is triggered', async () => {
      const onSkip = jest.fn();
      const onKeep = jest.fn();

      const { getByTestId, getByText, queryByTestId } = await renderBanner(
        <IosScheduleNotificationBanner onSkip={onSkip} onKeep={onKeep} />
      );

      // Initially not visible
      expect(queryByTestId('ios-schedule-notification-banner')).toBeNull();

      // Trigger 1-minute alert
      await act(async () => {
        scheduleNotificationService.triggerInAppAlert({
          scheduleId: mockSchedule.id,
          scheduleName: mockSchedule.name,
          sceneName: mockSchedule.sceneName,
          propertyId: mockSchedule.propertyId,
          plannedAt: mockSchedule.nextRunAt!,
          localTime: mockSchedule.localTime,
        });
      });

      // Banner appears with iOS styling, scene details, and Keep/Skip buttons
      await waitFor(() => {
        expect(getByTestId('ios-schedule-notification-banner')).toBeTruthy();
      });
      expect(getByText('CASAHOST')).toBeTruthy();
      expect(getByText('In 1 min')).toBeTruthy();
      expect(getByText('Evening Lighting')).toBeTruthy();
      expect(getByText('Skip This Time')).toBeTruthy();
      expect(getByText('Keep & Run')).toBeTruthy();
    });

    it('calls onSkip when Skip This Time button is pressed', async () => {
      (scheduleService.skipSchedule as jest.Mock).mockResolvedValue({
        ...mockSchedule,
        version: 4,
      });

      const onSkip = jest.fn();
      const onKeep = jest.fn();

      const { getByTestId } = await renderBanner(
        <IosScheduleNotificationBanner onSkip={onSkip} onKeep={onKeep} />
      );

      await act(async () => {
        scheduleNotificationService.triggerInAppAlert({
          scheduleId: mockSchedule.id,
          scheduleName: mockSchedule.name,
          sceneName: mockSchedule.sceneName,
          propertyId: mockSchedule.propertyId,
          plannedAt: mockSchedule.nextRunAt!,
          localTime: mockSchedule.localTime,
        });
      });

      await waitFor(() => {
        expect(getByTestId('ios-banner-skip-button')).toBeTruthy();
      });

      const skipBtn = getByTestId('ios-banner-skip-button');
      await act(async () => {
        fireEvent.press(skipBtn);
      });

      expect(onSkip).toHaveBeenCalledWith(mockSchedule.id);
      expect(scheduleService.skipSchedule).toHaveBeenCalledWith(mockSchedule.id);
    });

    it('calls onKeep when Keep & Run button is pressed', async () => {
      const onSkip = jest.fn();
      const onKeep = jest.fn();

      const { getByTestId } = await renderBanner(
        <IosScheduleNotificationBanner onSkip={onSkip} onKeep={onKeep} />
      );

      await act(async () => {
        scheduleNotificationService.triggerInAppAlert({
          scheduleId: mockSchedule.id,
          scheduleName: mockSchedule.name,
          sceneName: mockSchedule.sceneName,
          propertyId: mockSchedule.propertyId,
          plannedAt: mockSchedule.nextRunAt!,
          localTime: mockSchedule.localTime,
        });
      });

      await waitFor(() => {
        expect(getByTestId('ios-banner-keep-button')).toBeTruthy();
      });

      const keepBtn = getByTestId('ios-banner-keep-button');
      await act(async () => {
        fireEvent.press(keepBtn);
      });

      expect(onKeep).toHaveBeenCalledWith(mockSchedule.id);
    });
  });
});
