import { InactiveRealtimeClient, RealtimeDisabledError } from '../realtime/realtime-client';
import { ENV } from '../config/env';

describe('Realtime SSE security boundary', () => {
  it('enables the filtered Owner stream unless an environment explicitly disables it', () => {
    expect(ENV.realtimeEnabled).toBe(true);
  });

  it('reports status as BLOCKED_BY_POLICY when realtime is disabled', () => {
    const client = new InactiveRealtimeClient();
    expect(client.status).toBe('BLOCKED_BY_POLICY');
  });

  it('rejects connection attempt with typed RealtimeDisabledError and safeUserMessage', async () => {
    const client = new InactiveRealtimeClient();
    let caughtError: unknown;
    try {
      await client.connect();
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(RealtimeDisabledError);
    const typedError = caughtError as RealtimeDisabledError;
    expect(typedError.code).toBe('GAP_SSE_SEC_01');
    expect(typedError.safeUserMessage).toBe('Live connection is temporarily unavailable. Pull to refresh to update.');
    expect(client.status).toBe('BLOCKED_BY_POLICY');
  });

  it('keeps the explicit inactive policy test double side-effect free', () => {
    const client = new InactiveRealtimeClient();
    const mockCallback = jest.fn();

    const unsubscribe = client.subscribe('DEVICE_STATE_CHANGED', mockCallback);
    expect(typeof unsubscribe).toBe('function');

    // Simulate internal test event
    client._emitMockEvent('DEVICE_STATE_CHANGED', { state: 'ON' });
    expect(mockCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'DEVICE_STATE_CHANGED',
        data: { state: 'ON' },
      })
    );

    unsubscribe();
  });
});

