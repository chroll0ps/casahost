import { QueryClient } from '@tanstack/react-query';
import { deviceService } from '../services/device-service';
import { deviceKeys } from '../state/device-keys';
import {
  OwnerRealtimeClient,
  parseSseFrames,
  realtimeClient,
  realtimeClient as sharedRealtimeClient,
} from '../realtime/realtime-client';
import {
  configureOwnerRealtime,
  normalizeRealtimePayload,
  ownerRealtime,
} from '../realtime/owner-realtime';
import { IAuthTokenProvider } from '../api/auth-token-provider';
import { OwnerDeviceDto } from '../types/device';
import { RealtimeStatus } from '../realtime/types';

class FakeXhr {
  readyState = 0;
  status = 0;
  responseText = '';
  url = '';
  method = '';
  headers: Record<string, string> = {};
  onreadystatechange: (() => void) | null = null;
  onprogress: (() => void) | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  open(method: string, url: string): void { this.method = method; this.url = url; this.readyState = 1; }
  setRequestHeader(name: string, value: string): void { this.headers[name] = value; }
  send(): void { this.status = 200; this.readyState = 2; this.onreadystatechange?.(); }
  abort(): void { this.readyState = 0; }
}

const tokenProvider: IAuthTokenProvider = {
  getToken: jest.fn(async () => 'jwt-test-value'),
  setToken: jest.fn(),
  clearToken: jest.fn(),
};

const makeDevice = (overrides: Partial<OwnerDeviceDto> = {}): OwnerDeviceDto => ({
  id: 14,
  deviceKey: 'light-14',
  displayName: 'Bedroom Light',
  deviceType: 'LIGHT',
  propertyId: 4,
  roomId: 8,
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: ['POWER', 'BRIGHTNESS'],
  canView: true,
  canControl: true,
  allowedCommands: ['TURN_ON', 'TURN_OFF'],
  statePayload: '{"state":{"power":"ON","brightness":100}}',
  latestTelemetry: '{}',
  ...overrides,
});

describe('M4-R6 authenticated Owner realtime', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    realtimeClient.disconnect();
  });

  it('M4-R6-01/02 sends Bearer + SSE headers and never puts JWT in URL', async () => {
    const xhr = new FakeXhr();
    const client = new OwnerRealtimeClient({
      endpointUrl: 'https://api.example.test/api/owner/realtime/stream',
      tokenProvider,
      xhrFactory: () => xhr as unknown as XMLHttpRequest,
    });
    await client.connect();
    expect(xhr.method).toBe('GET');
    expect(xhr.url).toBe('https://api.example.test/api/owner/realtime/stream');
    expect(xhr.url).not.toContain('jwt-test-value');
    expect(xhr.headers.Authorization).toBe('Bearer jwt-test-value');
    expect(xhr.headers.Accept).toBe('text/event-stream');
    client.disconnect();
  });

  it('M4-R6-07 parses wrapped state frames without divergent rules', () => {
    const parsed = parseSseFrames(
      'event: DEVICE_STATE_CHANGED\ndata: {"deviceId":14,"state":"{\\"state\\":{\\"power\\":\\"OFF\\"}}"}\n\n'
    );
    expect(parsed.frames).toHaveLength(1);
    expect(normalizeRealtimePayload(JSON.parse(parsed.frames[0].data), 'state')).toEqual({ power: 'OFF' });
  });

  it('routes a complete SSE frame from incremental onprogress before XHR onload', async () => {
    const xhr = new FakeXhr();
    const client = new OwnerRealtimeClient({
      endpointUrl: 'https://api.example.test/api/owner/realtime/stream',
      tokenProvider,
      xhrFactory: () => xhr as unknown as XMLHttpRequest,
    });
    const received: string[] = [];
    const unsubscribe = client.subscribe('DEVICE_STATE_CHANGED', (message) => {
      received.push(String((message.data as Record<string, unknown>).stateRevision));
    });
    await client.connect();

    xhr.responseText = 'event: DEVICE_STATE_CHANGED\ndata: {"deviceId":14,"stateRevision":52}\n';
    xhr.onprogress?.();
    expect(received).toEqual([]); // an incomplete frame is retained

    xhr.responseText += '\n';
    xhr.onprogress?.();
    expect(received).toEqual(['52']); // frame is routed at progress time

    unsubscribe();
    client.disconnect();
  });

  it('M4-R6-03..06/08..10 patches detail, all, room, and property caches from the committed event only', async () => {
    const queryClient = new QueryClient();
    const current = makeDevice();
    queryClient.setQueryData(deviceKeys.detail(14), current);
    queryClient.setQueryData(deviceKeys.all, [current]);
    queryClient.setQueryData(deviceKeys.byProperty(4), [current]);
    queryClient.setQueryData(deviceKeys.byRoom(8), [current]);
    configureOwnerRealtime(queryClient);
    const getDetail = jest.spyOn(deviceService, 'getOwnerDeviceDetail');
    realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', {
      deviceId: 14,
      state: '{"state":{"power":"OFF","brightness":20,"position":40}}',
      stateRevision: 41,
    });

    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(14))?.statePayload).toContain('OFF');
    expect(queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.all)?.[0].statePayload).toContain('OFF');
    expect(queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byRoom(8))?.[0].statePayload).toContain('position');
    expect(getDetail).not.toHaveBeenCalled();
  });

  it('M4-R8-01 ignores duplicate and out-of-order device state revisions without REST reads', async () => {
    const queryClient = new QueryClient();
    const current = makeDevice();
    queryClient.setQueryData(deviceKeys.detail(14), current);
    configureOwnerRealtime(queryClient);
    const getDetail = jest.spyOn(deviceService, 'getOwnerDeviceDetail');

    realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', {
      deviceId: 14,
      state: '{"state":{"power":"OFF"}}',
      stateRevision: 51,
    });
    realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', {
      deviceId: 14,
      state: '{"state":{"power":"ON"}}',
      stateRevision: 50,
    });
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(14))?.statePayload)
      .toContain('OFF');
    expect(getDetail).not.toHaveBeenCalled();
  });

  it('keeps the newest Light, Curtain, and AC committed state revision', () => {
    const queryClient = new QueryClient();
    const devices = [
      makeDevice({ id: 314, deviceType: 'LIGHT', statePayload: '{"isOn":false}' }),
      makeDevice({ id: 315, deviceType: 'CURTAIN', statePayload: '{"position":0}' }),
      makeDevice({ id: 316, deviceType: 'AIR_CONDITIONER', statePayload: '{"temperature":21}' }),
    ];
    devices.forEach((device) => queryClient.setQueryData(deviceKeys.detail(device.id), device));
    configureOwnerRealtime(queryClient);

    for (const [device, newer, older] of [
      [devices[0], '{"isOn":true}', '{"isOn":false}'],
      [devices[1], '{"position":80}', '{"position":20}'],
      [devices[2], '{"temperature":25}', '{"temperature":22}'],
    ] as const) {
      realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', {
        deviceId: device.id,
        state: newer,
        stateRevision: 200,
      });
      realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', {
        deviceId: device.id,
        state: older,
        stateRevision: 199,
      });
      expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(device.id))?.statePayload).toBe(newer);
    }
    queryClient.clear();
  });

  it('patches temperature, presence, and gas telemetry from SSE without detail GETs or unrelated cache rewrites', () => {
    const queryClient = new QueryClient();
    const devices = [
      makeDevice({ id: 324, deviceType: 'TEMPERATURE_SENSOR', latestTelemetry: '{}' }),
      makeDevice({ id: 325, deviceType: 'PRESENCE_SENSOR', latestTelemetry: '{}' }),
      makeDevice({ id: 326, deviceType: 'GAS_SENSOR', latestTelemetry: '{}' }),
    ];
    devices.forEach((device) => queryClient.setQueryData(deviceKeys.detail(device.id), device));
    queryClient.setQueryData(deviceKeys.byProperty(4), devices);
    const unrelatedProperty = [makeDevice({ id: 399, propertyId: 99, roomId: 98 })];
    queryClient.setQueryData(deviceKeys.byProperty(99), unrelatedProperty);
    configureOwnerRealtime(queryClient);
    const getDetail = jest.spyOn(deviceService, 'getOwnerDeviceDetail');
    const getAll = jest.spyOn(queryClient.getQueryCache(), 'getAll');

    const updates = [
      { deviceId: 324, telemetry: '{"temperature":23.5,"humidity":48}' },
      { deviceId: 325, telemetry: '{"presence":true,"motionDetected":true}' },
      { deviceId: 326, telemetry: '{"gasLevelPercent":17,"gasAlarm":false}' },
    ];
    updates.forEach((update, index) => realtimeClient._emitMockEvent('TELEMETRY_UPDATED', {
      ...update,
      ingestedAt: `2026-10-05T12:00:0${index}.000Z`,
    }));

    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(324))?.latestTelemetry).toContain('23.5');
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(325))?.latestTelemetry).toContain('presence');
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(326))?.latestTelemetry).toContain('gasLevelPercent');
    expect(queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byProperty(99))).toBe(unrelatedProperty);
    expect(getDetail).not.toHaveBeenCalled();
    expect(getAll).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it('drops older telemetry ingestion frames after a newer sensor update', () => {
    const queryClient = new QueryClient();
    const sensor = makeDevice({ id: 334, deviceType: 'TEMPERATURE_SENSOR', latestTelemetry: '{}' });
    queryClient.setQueryData(deviceKeys.detail(sensor.id), sensor);
    configureOwnerRealtime(queryClient);

    realtimeClient._emitMockEvent('TELEMETRY_UPDATED', {
      deviceId: sensor.id,
      telemetry: '{"temperature":26}',
      ingestedAt: '2026-10-05T12:00:02.000Z',
    });
    realtimeClient._emitMockEvent('TELEMETRY_UPDATED', {
      deviceId: sensor.id,
      telemetry: '{"temperature":20}',
      ingestedAt: '2026-10-05T12:00:01.000Z',
    });

    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(sensor.id))?.latestTelemetry).toContain('26');
    queryClient.clear();
  });

  it('patches only a cached property device and does not create an uncached detail query', () => {
    const queryClient = new QueryClient();
    const device = makeDevice({ id: 344, statePayload: '{"state":{"power":"ON"}}' });
    queryClient.setQueryData(deviceKeys.byProperty(4), [device]);
    configureOwnerRealtime(queryClient);
    const getAll = jest.spyOn(queryClient.getQueryCache(), 'getAll');

    realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', {
      deviceId: device.id,
      state: '{"state":{"power":"OFF"}}',
      stateRevision: 301,
      stateChanged: false,
    });

    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(device.id))).toBeUndefined();
    expect(queryClient.getQueryData<OwnerDeviceDto[]>(deviceKeys.byProperty(4))?.[0].statePayload).toContain('OFF');
    expect(getAll).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it('M4-R6-11 drops events for devices absent from the authorized cache', async () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const getDetail = jest.spyOn(deviceService, 'getOwnerDeviceDetail');
    realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', { deviceId: 999, state: '{"state":{"power":"OFF"}}' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getDetail).not.toHaveBeenCalled();
  });

  it('M4-R6-15 keeps subscriptions removable and does not duplicate callbacks', () => {
    const client = new OwnerRealtimeClient({ tokenProvider });
    const listener = jest.fn();
    const unsubscribe = client.subscribe('DEVICE_STATE_CHANGED', listener);
    client._emitMockEvent('DEVICE_STATE_CHANGED', { deviceId: 14 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    client._emitMockEvent('DEVICE_STATE_CHANGED', { deviceId: 14 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('M4-R6-16 uses one shared coordinator instance for every screen', () => {
    expect(ownerRealtime).toBeDefined();
    expect(sharedRealtimeClient).toBe(realtimeClient);
  });

  it('M4-R8-02 keeps the committed event patch authoritative without a background GET', async () => {
    const queryClient = new QueryClient();
    const current = makeDevice();
    queryClient.setQueryData(deviceKeys.detail(14), current);
    configureOwnerRealtime(queryClient);
    const getDetail = jest.spyOn(deviceService, 'getOwnerDeviceDetail');
    realtimeClient._emitMockEvent('DEVICE_STATE_CHANGED', { deviceId: 14, state: '{"state":{"power":"OFF"}}' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queryClient.getQueryData<OwnerDeviceDto>(deviceKeys.detail(14))?.statePayload).toContain('OFF');
    expect(getDetail).not.toHaveBeenCalled();
  });

  it('performs one bounded active-query recovery per reconnect transition', async () => {
    const queryClient = new QueryClient();
    configureOwnerRealtime(queryClient);
    const refetch = jest.spyOn(queryClient, 'refetchQueries').mockResolvedValue([] as never);
    const coordinator = ownerRealtime as unknown as { started: boolean };
    coordinator.started = true;
    const stream = realtimeClient as unknown as { setStatus: (status: RealtimeStatus) => void };

    stream.setStatus('DISCONNECTED');
    stream.setStatus('CONNECTED'); // Initial connection uses initial snapshots.
    stream.setStatus('DISCONNECTED');
    stream.setStatus('CONNECTED'); // A reconnect gets one bounded recovery.
    expect(refetch).toHaveBeenCalledTimes(4);

    jest.spyOn(realtimeClient, 'connect').mockResolvedValue(undefined);
    await ownerRealtime.connectAndSync();
    expect(refetch).toHaveBeenCalledTimes(4);

    ownerRealtime.stop();
    queryClient.clear();
  });
});
