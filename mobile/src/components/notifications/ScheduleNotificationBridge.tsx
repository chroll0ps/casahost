/**
 * Keeps native schedule reminders synchronized while the authenticated Owner
 * shell is active. The bridge is deliberately UI-free so notifications do
 * not depend on the Schedule screen being open.
 */

import React, { useEffect, useState } from 'react';
import { InteractionManager } from 'react-native';
import { useAuthStore } from '../../auth/auth-store';
import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerSchedules } from '../../hooks/useSchedules';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { scheduleNotificationService } from '../../services/schedule-notification-service';

const AuthenticatedScheduleNotificationBridge: React.FC = () => {
  const { data: properties } = useOwnerProperties();
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const propertyId = resolveEffectivePropertyId(selectedPropertyId, properties);
  const schedules = useOwnerSchedules(propertyId);

  useEffect(() => {
    if (propertyId == null) {
      void scheduleNotificationService.clearScheduledNotifications();
      return;
    }
    if (!schedules.data) return;
    void scheduleNotificationService.syncSchedules(schedules.data);
  }, [propertyId, schedules.data]);

  return null;
};

/** Mounts only for an authenticated Owner session. */
export const ScheduleNotificationBridge: React.FC = () => {
  const sessionState = useAuthStore((state) => state.sessionState);
  const [afterFirstPaint, setAfterFirstPaint] = useState(false);

  // Native reminder synchronization is useful globally, but it is not
  // required to render the first authenticated screen. Defer mounting the
  // schedule query until navigation and the initial frame have settled so a
  // cold start is not blocked by a second property/schedule fetch tree.
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setAfterFirstPaint(true));
    return () => task.cancel();
  }, []);

  useEffect(() => {
    if (
      sessionState === 'NO_SESSION' ||
      sessionState === 'SESSION_EXPIRED' ||
      sessionState === 'LOGGING_OUT'
    ) {
      void scheduleNotificationService.clearScheduledNotifications();
    }
  }, [sessionState]);

  if (sessionState !== 'UNLOCKED' || !afterFirstPaint) return null;
  return <AuthenticatedScheduleNotificationBridge />;
};
