import { QueryClient } from '@tanstack/react-query';
import { deviceKeys } from '../state/device-keys';
import { eventKeys, mergePropertyActivity, recordDeviceCommandActivity } from '../state/activity-cache';
import { rememberDeviceQueryData } from '../state/device-cache';

describe('dashboard command activity projection', () => {
  it('records an accepted command immediately without pretending it succeeded', () => {
    const client = new QueryClient();
    client.setQueryData(deviceKeys.byProperty(4), [{
      id: 15,
      propertyId: 4,
      displayName: 'Entry Light',
      canView: true,
      deviceType: 'LIGHT',
    }]);

    recordDeviceCommandActivity(client, 15, 'cmd_123', 'SENT', 'TURN_ON', undefined, '2026-09-10T10:00:00.000Z');

    const rows = client.getQueryData<any[]>(eventKeys.commands(4)) || [];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      type: 'DEVICE_COMMAND',
      commandStatus: 'SENT',
      description: 'Entry Light · Turn on requested',
      housingId: 4,
    }));
  });

  it('keeps local command activity visible while remote events are unavailable', () => {
    const rows = mergePropertyActivity(4, [], [{
      id: 'command:cmd_123',
      requestId: 'cmd_123',
      commandStatus: 'SENT',
      commandLabel: 'Turn on',
      type: 'DEVICE_COMMAND',
      source: 'Device controls',
      description: 'Entry Light · Turn on requested',
      severity: 'INFO',
      housingId: 4,
      deviceId: 15,
      createdAt: '2026-09-10T10:00:00.000Z',
    }]);

    expect(rows[0].description).toContain('Turn on requested');
  });

  it('uses the indexed device for command activity without scanning all query caches', () => {
    const client = new QueryClient();
    const device = {
      id: 15,
      propertyId: 4,
      displayName: 'Entry Light',
      canView: true,
      deviceType: 'LIGHT',
    };
    rememberDeviceQueryData(client, deviceKeys.byProperty(4), [device]);
    const getAll = jest.spyOn(client.getQueryCache(), 'getAll');

    recordDeviceCommandActivity(client, 15, 'cmd_indexed', 'SUCCESS', 'TURN_ON');

    expect(client.getQueryData<any[]>(eventKeys.commands(4))?.[0]).toEqual(expect.objectContaining({
      requestId: 'cmd_indexed',
      commandStatus: 'SUCCESS',
    }));
    expect(getAll).not.toHaveBeenCalled();
    getAll.mockRestore();
    client.clear();
  });
});
