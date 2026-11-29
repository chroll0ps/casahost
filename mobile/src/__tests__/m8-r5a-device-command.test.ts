import { commandFailureMessage } from '../hooks/useDeviceCommand';

describe('M8-R5A device command feedback', () => {
  it('humanizes controller readiness failures', () => {
    expect(commandFailureMessage(undefined, 'CONTROLLER_OFFLINE')).toBe('This controller is currently offline.');
    expect(commandFailureMessage(undefined, 'CONTROLLER_NOT_READY')).toBe('This controller is currently offline.');
    expect(commandFailureMessage(undefined, 'CONTROLLER_CONFIGURATION_OUT_OF_SYNC')).toBe('This controller is currently offline.');
  });

  it('humanizes terminal command outcomes without exposing technical status', () => {
    expect(commandFailureMessage('FAILED')).toContain('could not complete');
    expect(commandFailureMessage('TIMEOUT')).toContain('Confirmation is taking longer');
    expect(commandFailureMessage('TIMEOUT')).not.toMatch(/failed|did not respond|TTL_EXPIRED/i);
    expect(commandFailureMessage('REJECTED')).toContain('rejected');
    expect(commandFailureMessage('FAILED', 'MQTT_PUBLISH_FAILED')).toContain('Unable to send');
    expect(commandFailureMessage('FAILED')).not.toMatch(/DeviceCommand|MQTT|HTTP|exception/i);
  });
});
