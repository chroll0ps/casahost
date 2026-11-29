/**
 * CASAHOST Owner Mobile — 1-Minute Prior Schedule Notification Service
 * 
 * Delivers flagship iOS-style native push notifications and in-app alerts
 * exactly 1 minute prior to scheduled scene runs, offering the owner
 * actionable choices: [Keep & Run] vs [Skip This Time].
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { ScheduleSummaryDto } from '../types/schedule';
import { scheduleService } from './schedule-service';

export const CASAHOST_SCHEDULE_CATEGORY_ID = 'CASAHOST_SCHEDULE_REMINDER';
export const ACTION_KEEP_RUN = 'KEEP_RUN_ACTION';
export const ACTION_SKIP_TIME = 'SKIP_TIME_ACTION';

export interface ScheduleAlertData {
  scheduleId: number;
  scheduleName: string;
  sceneName?: string | null;
  propertyId: number;
  plannedAt: string;
  localTime: string;
}

type AlertListener = (alert: ScheduleAlertData | null) => void;
type ActionCallback = (scheduleId: number, action: 'KEEP' | 'SKIP') => void;

class ScheduleNotificationService {
  private initialized = false;
  private responseSubscription: Notifications.Subscription | null = null;
  private activeAlertListeners = new Set<AlertListener>();
  private actionCallbacks = new Set<ActionCallback>();
  private activeAlert: ScheduleAlertData | null = null;
  private activeTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private scheduledTriggerTimes = new Map<number, number>();
  private notificationsAllowed = true;

  /**
   * Initialize notification handlers, categories, and action listeners.
   */
  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      // 1. Setup notification presentation behavior
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });

      // 2. Request permissions on native iOS
      if (Platform.OS === 'ios') {
        const permission = await Notifications.requestPermissionsAsync({
          ios: {
            allowAlert: true,
            allowBadge: true,
            allowSound: true,
          },
        });
        this.notificationsAllowed = permission.granted;
        if (!this.notificationsAllowed) {
          // Avoid prompting repeatedly during every schedule refresh. The
          // owner can enable alerts later from iOS Settings.
          this.initialized = true;
          return;
        }
      }

      // 3. Register native iPhone interactive notification category
      await Notifications.setNotificationCategoryAsync(CASAHOST_SCHEDULE_CATEGORY_ID, [
        {
          identifier: ACTION_KEEP_RUN,
          buttonTitle: 'Keep & Run',
          options: {
            opensAppToForeground: false,
          },
        },
        {
          identifier: ACTION_SKIP_TIME,
          buttonTitle: 'Skip This Time',
          options: {
            isDestructive: true,
            opensAppToForeground: false,
          },
        },
      ]);

      // 4. Listen for user response on the native notification (Lock Screen / Banner)
      this.responseSubscription = Notifications.addNotificationResponseReceivedListener(
        async (response) => {
          const data = response.notification.request.content.data as ScheduleAlertData | undefined;
          if (!data?.scheduleId) return;

          const actionIdentifier = response.actionIdentifier;

          if (actionIdentifier === ACTION_SKIP_TIME) {
            await this.handleSkip(data.scheduleId);
          } else if (actionIdentifier === ACTION_KEEP_RUN) {
            this.handleKeep(data.scheduleId);
          }
        }
      );

      this.initialized = true;
    } catch (err) {
      console.warn('[ScheduleNotificationService] Init error:', err);
    }
  }

  /**
   * Synchronizes upcoming schedules: calculates `nextRunAt - 60 seconds`.
   * Schedules a local notification and in-app timer if due in the future.
   */
  async syncSchedules(schedules: ScheduleSummaryDto[]): Promise<void> {
    await this.init();

    if (!this.notificationsAllowed) return;

    const now = Date.now();
    const activeScheduleIds = new Set<number>();

    for (const schedule of schedules) {
      const plannedTime = schedule.nextRunAt ? Date.parse(schedule.nextRunAt) : Number.NaN;
      if (!schedule.enabled || !Number.isFinite(plannedTime) || plannedTime <= now) {
        await this.cancelScheduleNotification(schedule.id);
        continue;
      }

      activeScheduleIds.add(schedule.id);
      // If the app syncs inside the final minute, the exact alert instant is
      // already in the past. Schedule it immediately instead of silently
      // dropping the reminder; never schedule after the actual run time.
      const triggerTime = Math.min(plannedTime, Math.max(plannedTime - 60_000, now + 1_000));
      const identifier = `casahost-schedule-prerun-${schedule.id}`;

      if (this.scheduledTriggerTimes.get(schedule.id) === triggerTime) {
        this.scheduleInAppAlertTimer(schedule, triggerTime - now);
        continue;
      }

      try {
        if (this.scheduledTriggerTimes.has(schedule.id)) {
          await Notifications.cancelScheduledNotificationAsync(identifier);
        }
        await Notifications.scheduleNotificationAsync({
          identifier,
          content: {
            title: 'CASAHOST · Upcoming Scene',
            subtitle: schedule.name,
            body: 'This scene will run in about 1 minute. Keep this run or skip it from here.',
            categoryIdentifier: CASAHOST_SCHEDULE_CATEGORY_ID,
            sound: 'default',
            interruptionLevel: 'active',
            data: {
              scheduleId: schedule.id,
              scheduleName: schedule.name,
              sceneName: schedule.sceneName,
              propertyId: schedule.propertyId,
              plannedAt: schedule.nextRunAt,
              localTime: schedule.localTime,
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(triggerTime),
          },
        });

        this.scheduledTriggerTimes.set(schedule.id, triggerTime);

        // Also schedule in-app timer for foreground experience
        this.scheduleInAppAlertTimer(schedule, triggerTime - now);
      } catch (err) {
        this.scheduledTriggerTimes.delete(schedule.id);
        console.warn('[ScheduleNotificationService] Failed to schedule notification:', err);
      }
    }

    // Remove reminders for schedules that are no longer returned by the
    // authoritative property query (deleted, disabled, or past their next
    // occurrence). This prevents stale iPhone alerts after a refresh. Native
    // pending requests are also inspected because iOS keeps them across an
    // app restart while this service's in-memory map starts empty.
    const staleScheduleIds = Array.from(this.scheduledTriggerTimes.keys()).filter(
      (scheduleId) => !activeScheduleIds.has(scheduleId)
    );
    await Promise.all(staleScheduleIds.map((scheduleId) => this.cancelScheduleNotification(scheduleId)));

    try {
      const pending = await Notifications.getAllScheduledNotificationsAsync();
      const nativeStaleIds = pending
        .map((request) => request.identifier)
        .filter((identifier): identifier is string => {
          if (!identifier?.startsWith('casahost-schedule-prerun-')) return false;
          const scheduleId = Number(identifier.slice('casahost-schedule-prerun-'.length));
          return Number.isInteger(scheduleId) && !activeScheduleIds.has(scheduleId);
        });
      await Promise.all(nativeStaleIds.map((identifier) => Notifications.cancelScheduledNotificationAsync(identifier)));
    } catch {
      // Native scheduling remains best-effort; the current sync is still
      // authoritative for reminders created during this process lifetime.
    }
  }

  /**
   * Schedule timer to trigger in-app banner if user is inside the app when 1-minute alert fires.
   */
  private scheduleInAppAlertTimer(schedule: ScheduleSummaryDto, delayMs: number): void {
    if (this.activeTimers.has(schedule.id)) {
      clearTimeout(this.activeTimers.get(schedule.id)!);
    }

    if (delayMs > 0 && delayMs < 86_400_000) {
      const timer = setTimeout(() => {
        this.triggerInAppAlert({
          scheduleId: schedule.id,
          scheduleName: schedule.name,
          sceneName: schedule.sceneName,
          propertyId: schedule.propertyId,
          plannedAt: schedule.nextRunAt!,
          localTime: schedule.localTime,
        });
      }, delayMs);
      this.activeTimers.set(schedule.id, timer);
    }
  }

  /**
   * Cancel scheduled notification for a schedule.
   */
  async cancelScheduleNotification(scheduleId: number): Promise<void> {
    const timer = this.activeTimers.get(scheduleId);
    if (timer) {
      clearTimeout(timer);
      this.activeTimers.delete(scheduleId);
    }

    this.scheduledTriggerTimes.delete(scheduleId);

    try {
      await Notifications.cancelScheduledNotificationAsync(`casahost-schedule-prerun-${scheduleId}`);
    } catch {
      // ignore
    }

    if (this.activeAlert?.scheduleId === scheduleId) {
      this.dismissActiveAlert();
    }
  }

  /**
   * Trigger the in-app flagship iOS notification banner.
   */
  triggerInAppAlert(alert: ScheduleAlertData): void {
    this.activeAlert = alert;
    this.activeAlertListeners.forEach((listener) => listener(alert));
  }

  /**
   * Dismiss the active in-app banner.
   */
  dismissActiveAlert(): void {
    if (!this.activeAlert) return;
    this.activeAlert = null;
    this.activeAlertListeners.forEach((listener) => listener(null));
  }

  /**
   * Handler when owner selects "Skip This Time".
   */
  async handleSkip(scheduleId: number): Promise<void> {
    this.dismissActiveAlert();
    try {
      await scheduleService.skipSchedule(scheduleId);
      this.actionCallbacks.forEach((cb) => cb(scheduleId, 'SKIP'));
    } catch (err) {
      console.warn('[ScheduleNotificationService] Error skipping schedule:', err);
    }
  }

  /**
   * Handler when owner selects "Keep & Run".
   */
  handleKeep(scheduleId: number): void {
    this.dismissActiveAlert();
    this.actionCallbacks.forEach((cb) => cb(scheduleId, 'KEEP'));
  }

  /**
   * Subscribe to in-app banner display changes.
   */
  subscribeActiveAlert(listener: AlertListener): () => void {
    this.activeAlertListeners.add(listener);
    if (this.activeAlert) listener(this.activeAlert);
    return () => {
      this.activeAlertListeners.delete(listener);
    };
  }

  /**
   * Subscribe to Keep/Skip action results.
   */
  onAction(callback: ActionCallback): () => void {
    this.actionCallbacks.add(callback);
    return () => {
      this.actionCallbacks.delete(callback);
    };
  }

  /**
   * Simulate a 1-minute alert immediately (useful for testing and demoing).
   */
  simulateOneMinuteAlert(schedule: ScheduleSummaryDto): void {
    this.triggerInAppAlert({
      scheduleId: schedule.id,
      scheduleName: schedule.name,
      sceneName: schedule.sceneName,
      propertyId: schedule.propertyId,
      plannedAt: schedule.nextRunAt || new Date(Date.now() + 60_000).toISOString(),
      localTime: schedule.localTime,
    });
  }

  cleanup(): void {
    this.responseSubscription?.remove();
    this.responseSubscription = null;
    this.activeTimers.forEach((timer) => clearTimeout(timer));
    this.activeTimers.clear();
    this.scheduledTriggerTimes.clear();
    this.activeAlert = null;
    this.activeAlertListeners.clear();
    this.actionCallbacks.clear();
    this.initialized = false;
    this.notificationsAllowed = true;
  }

  /** Cancel only CASAHOST schedule reminders when the authenticated session ends. */
  async clearScheduledNotifications(): Promise<void> {
    const scheduleIds = Array.from(this.scheduledTriggerTimes.keys());
    this.scheduledTriggerTimes.clear();
    this.activeTimers.forEach((timer) => clearTimeout(timer));
    this.activeTimers.clear();
    this.dismissActiveAlert();

    const identifiers = scheduleIds.map((scheduleId) => `casahost-schedule-prerun-${scheduleId}`);
    try {
      const pending = await Notifications.getAllScheduledNotificationsAsync();
      pending.forEach((request) => {
        if (request.identifier?.startsWith('casahost-schedule-prerun-')) identifiers.push(request.identifier);
      });
    } catch {
      // Keep the deterministic in-memory identifiers as a fallback.
    }

    await Promise.all(
      Array.from(new Set(identifiers)).map((identifier) =>
        Notifications.cancelScheduledNotificationAsync(identifier).catch(() => undefined)
      )
    );
  }
}

export const scheduleNotificationService = new ScheduleNotificationService();
