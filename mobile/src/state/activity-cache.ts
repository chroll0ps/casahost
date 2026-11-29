import { QueryClient } from '@tanstack/react-query';
import { OwnerDeviceDto } from '../types/device';
import { OwnerActivityEvent } from '../types/event';
import { getIndexedAuthorizedDevice } from './device-cache';
import { deviceKeys } from './device-keys';

export const eventKeys = {
  byProperty: (propertyId: number) => ['owner', 'properties', propertyId, 'activity'] as const,
  commands: (propertyId: number) => ['owner', 'properties', propertyId, 'command-activity'] as const,
};

const terminalStatuses = new Set(['SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT']);

function cachedDevice(client: QueryClient, deviceId: number): OwnerDeviceDto | undefined {
  const detail = client.getQueryData<OwnerDeviceDto>(deviceKeys.detail(deviceId));
  if (detail?.canView && detail.propertyId > 0) return detail;
  const indexed = getIndexedAuthorizedDevice(client, deviceId);
  if (indexed?.canView && indexed.propertyId > 0) return indexed;
  for (const query of client.getQueryCache().getAll()) {
    const key = query.queryKey;
    if (key[0] !== 'owner' || !key.includes('devices') || !Array.isArray(query.state.data)) continue;
    const device = (query.state.data as OwnerDeviceDto[]).find((item) =>
      item.id === deviceId && item.canView && item.propertyId > 0);
    if (device) return device;
  }
  return undefined;
}

function actionLabel(command?: string, parameters?: Record<string, unknown>): string {
  switch (command) {
    case 'TURN_ON': return 'Turn on';
    case 'TURN_OFF': return 'Turn off';
    case 'OPEN': return 'Open';
    case 'CLOSE': return 'Close';
    case 'LOCK': return 'Lock';
    case 'UNLOCK': return 'Unlock';
    case 'SET_BRIGHTNESS': return typeof parameters?.brightness === 'number' ? `Brightness to ${parameters.brightness}%` : 'Brightness change';
    case 'SET_TEMPERATURE': return typeof parameters?.temperature === 'number' ? `Temperature to ${parameters.temperature}°C` : 'Temperature change';
    case 'SET_POSITION': return typeof parameters?.position === 'number' ? `Position to ${parameters.position}%` : 'Position change';
    case 'SET_MODE': return 'Mode change';
    case 'SET_FAN_SPEED': return 'Fan speed change';
    default: return 'Device change';
  }
}

/** Session-only projection of server-accepted commands, never a security audit or optimistic device state. */
export function recordDeviceCommandActivity(
  client: QueryClient,
  deviceId: number,
  requestId: string,
  status: string,
  command?: string,
  parameters?: Record<string, unknown>,
  timestamp = new Date().toISOString()
): void {
  if (!requestId || !['ACCEPTED', 'PENDING', 'SENT', ...terminalStatuses].includes(status)) return;
  const device = cachedDevice(client, deviceId);
  if (!device) return;
  const key = eventKeys.commands(device.propertyId);
  client.setQueryData<OwnerActivityEvent[]>(key, (existing = []) => {
    const id = `command:${requestId}`;
    const previous = existing.find((row) => row.id === id);
    // An ACK can beat the HTTP response; never regress a completed row to "requested".
    const effectiveStatus = previous?.commandStatus && terminalStatuses.has(previous.commandStatus)
      ? previous.commandStatus : status;
    const action = command ? actionLabel(command, parameters) : previous?.commandLabel || 'Device change';
    const outcome = effectiveStatus === 'SUCCESS' ? 'completed'
      : effectiveStatus === 'TIMEOUT' ? 'not confirmed'
        : ['FAILED', 'REJECTED'].includes(effectiveStatus) ? 'unsuccessful' : 'requested';
    const event: OwnerActivityEvent = {
      id, requestId, commandStatus: effectiveStatus, commandLabel: action,
      type: 'DEVICE_COMMAND', source: 'Device controls',
      description: `${device.displayName} · ${action} ${outcome}`,
      severity: ['FAILED', 'REJECTED', 'TIMEOUT'].includes(effectiveStatus) ? 'WARNING' : 'INFO',
      housingId: device.propertyId, deviceId, createdAt: previous?.createdAt || timestamp,
    };
    return [event, ...existing.filter((row) => row.id !== id)]
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')).slice(0, 50);
  });
}

export function mergePropertyActivity(
  propertyId: number,
  events: OwnerActivityEvent[],
  commands: OwnerActivityEvent[]
): OwnerActivityEvent[] {
  const authoritativeRequestIds = new Set(events.map((event) => event.requestId).filter(Boolean));
  return [...events, ...commands.filter((event) => !authoritativeRequestIds.has(event.requestId))]
    .filter((event) => event.housingId === propertyId)
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
    .slice(0, 10);
}
