import { deviceService } from '../services/device-service';
import { apiClient } from '../api/client';

describe('M4 Device Commands & Execution API', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('posts physical command to /api/owner/devices/{id}/commands with parameters', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      commandId: 999,
      deviceId: 42,
      status: 'PENDING',
      requestId: 'req-1',
    });

    const result = await deviceService.executeCommand(42, 'SET_TEMPERATURE', { temperature: 23.5 });

    expect(postSpy).toHaveBeenCalledWith('/api/owner/devices/42/commands', {
      command: 'SET_TEMPERATURE',
      parameters: JSON.stringify({ temperature: 23.5 }),
    });
    expect(result.status).toBe('PENDING');
  });

  it('posts simple command without parameters', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      commandId: 1000,
      deviceId: 42,
      status: 'SUCCESS',
      requestId: 'req-2',
    });

    const result = await deviceService.executeCommand(42, 'TURN_ON');

    expect(postSpy).toHaveBeenCalledWith('/api/owner/devices/42/commands', {
      command: 'TURN_ON',
      parameters: '{}',
    });
    expect(result.status).toBe('SUCCESS');
  });

  it('handles 202 ACCEPTED response with SENT status correctly', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      commandId: 1001,
      deviceId: 42,
      status: 'SENT',
      requestId: 'req-3',
    });

    const result = await deviceService.executeCommand(42, 'OPEN');
    expect(result.status).toBe('SENT');
  });

  it('fetches all authorized owner devices from GET /api/owner/devices', async () => {
    const mockDevices = [
      { id: 1, displayName: 'Lamp 1', deviceType: 'LIGHT' },
      { id: 2, displayName: 'AC 1', deviceType: 'AIR_CONDITIONER' },
    ];
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce(mockDevices);

    const result = await deviceService.getAllOwnerDevices();
    expect(result).toHaveLength(2);
    expect(result[0].displayName).toBe('Lamp 1');
  });

  it('fetches single device detail from GET /api/owner/devices/{id}', async () => {
    const mockDevice = { id: 10, displayName: 'Door Lock', deviceType: 'DOOR_LOCK' };
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce(mockDevice);

    const result = await deviceService.getOwnerDeviceDetail(10);
    expect(result.id).toBe(10);
    expect(result.displayName).toBe('Door Lock');
  });
});
