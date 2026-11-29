import { QueryClient } from '@tanstack/react-query';
import { eventKeys, mergePropertyActivity, recordDeviceCommandActivity } from '../state/activity-cache';
import { deviceKeys } from '../state/device-keys';
import { OwnerActivityEvent } from '../types/event';
import { OwnerDeviceDto } from '../types/device';
import { DeviceService } from '../services/device-service';
import { apiClient } from '../api/client';
import { queryClient } from '../state/query-client';

const device: OwnerDeviceDto = {
  id: 14, deviceKey: 'light-14', displayName: 'Living room light', deviceType: 'LIGHT',
  propertyId: 4, configurationStatus: 'CONFIGURED', operationalState: 'ONLINE',
  technicalCapabilities: ['POWER'], canView: true, canControl: true,
  allowedCommands: ['TURN_ON', 'TURN_OFF'], statePayload: '{"power":"OFF"}',
};

describe('device command dashboard activity', () => {
  let client: QueryClient;
  beforeEach(() => {
    client = new QueryClient();
    client.setQueryData(deviceKeys.byProperty(4), [device]);
  });
  afterEach(() => { client.clear(); queryClient.clear(); jest.restoreAllMocks(); });
  const rows = () => client.getQueryData<OwnerActivityEvent[]>(eventKeys.commands(4)) || [];

  it('shows an accepted change immediately without pretending the device succeeded', () => {
    recordDeviceCommandActivity(client, 14, 'request-1', 'SENT', 'TURN_ON');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].description).toBe('Living room light · Turn on requested');
    expect(rows()[0].commandStatus).toBe('SENT');
    expect(client.getQueryData<OwnerDeviceDto[]>(deviceKeys.byProperty(4))?.[0].statePayload).toBe(device.statePayload);
  });

  it('updates the same request from server completion and does not duplicate it', () => {
    recordDeviceCommandActivity(client, 14, 'request-1', 'SENT', 'TURN_ON');
    recordDeviceCommandActivity(client, 14, 'request-1', 'SUCCESS');
    recordDeviceCommandActivity(client, 14, 'request-1', 'SENT', 'TURN_ON');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].description).toBe('Living room light · Turn on completed');
  });

  it('enriches a completion arriving before the HTTP response without regressing status', () => {
    recordDeviceCommandActivity(client, 14, 'request-1', 'SUCCESS');
    recordDeviceCommandActivity(client, 14, 'request-1', 'PENDING', 'SET_BRIGHTNESS', { brightness: 40 });
    expect(rows()[0].description).toBe('Living room light · Brightness to 40% completed');
  });

  it('keeps unsuccessful and timed-out commands honest', () => {
    recordDeviceCommandActivity(client, 14, 'failed', 'FAILED', 'TURN_ON');
    recordDeviceCommandActivity(client, 14, 'timeout', 'TIMEOUT', 'TURN_OFF');
    expect(rows().every((event) => event.severity === 'WARNING')).toBe(true);
    expect(rows().map((event) => event.description).join(' ')).not.toContain('completed');
  });

  it('does not infer a property from unknown or non-device cache records', () => {
    client.setQueryData(['owner', 'properties'], [{ ...device, id: 999 }]);
    recordDeviceCommandActivity(client, 999, 'unknown', 'SENT');
    expect(rows()).toHaveLength(0);
    expect(mergePropertyActivity(5, [], [{ id: 'wrong', housingId: 4 } as OwnerActivityEvent])).toEqual([]);
  });

  it('retains command rows when the unrelated Event API returns no device events', () => {
    recordDeviceCommandActivity(client, 14, 'request-1', 'SENT', 'TURN_ON');
    expect(mergePropertyActivity(4, [], rows())).toHaveLength(1);
    const authoritative = { ...rows()[0], id: 55, description: 'Authoritative event' };
    expect(mergePropertyActivity(4, [authoritative], rows())).toEqual([authoritative]);
  });

  it('bounds the session projection and clears it with the server cache', () => {
    for (let i = 0; i < 60; i++) recordDeviceCommandActivity(client, 14, `request-${i}`, 'SENT');
    expect(rows()).toHaveLength(50);
    client.clear();
    expect(rows()).toHaveLength(0);
  });

  it('starts the HTTP POST immediately and records direct/group commands only after acceptance', async () => {
    queryClient.setQueryData(deviceKeys.byProperty(4), [device]);
    let resolve!: (value: { requestId: string; status: string }) => void;
    const post = jest.spyOn(apiClient, 'post').mockReturnValue(new Promise((done) => { resolve = done; }));
    const pending = new DeviceService().executeCommand(14, 'TURN_ON');
    expect(post).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(eventKeys.commands(4))).toBeUndefined();
    resolve({ requestId: 'request-1', status: 'SENT' });
    await pending;
    expect(queryClient.getQueryData(eventKeys.commands(4))).toBeUndefined();
    await new Promise((done) => setTimeout(done, 120));
    expect(queryClient.getQueryData<OwnerActivityEvent[]>(eventKeys.commands(4))?.[0].description).toContain('Turn on requested');
  });

  it('does not add accepted activity when HTTP fails', async () => {
    queryClient.setQueryData(deviceKeys.byProperty(4), [device]);
    jest.spyOn(apiClient, 'post').mockRejectedValue(new Error('unavailable'));
    await expect(new DeviceService().executeCommand(14, 'TURN_ON')).rejects.toThrow('unavailable');
    expect(queryClient.getQueryData(eventKeys.commands(4))).toBeUndefined();
  });
});
