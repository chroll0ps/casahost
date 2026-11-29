import { apiClient } from '../api/client';
import { deviceService } from '../services/device-service';

describe('device read cancellation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('passes cancellation through for command-status reconciliation', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      commandId: 8,
      requestId: 'req-8',
      status: 'PENDING',
    });
    const controller = new AbortController();

    await deviceService.getCommandStatus(8, 'req-8', controller.signal);

    expect(getSpy).toHaveBeenCalledWith(
      '/api/owner/devices/8/commands/req-8',
      { signal: controller.signal },
    );
  });

  it('passes cancellation through for post-command device-detail reconciliation', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({ id: 8 });
    const controller = new AbortController();

    await deviceService.getOwnerDeviceDetail(8, controller.signal);

    expect(getSpy).toHaveBeenCalledWith('/api/owner/devices/8', { signal: controller.signal });
  });
});
