import { Notification } from 'electron';

import type { ShowNotificationRequest } from '../../shared/desktop-api';

export function showNativeNotification(request: ShowNotificationRequest): void {
  if (!Notification.isSupported()) {
    throw new Error('Native notifications are unavailable on this system.');
  }

  new Notification({ title: request.title, body: request.body }).show();
}

