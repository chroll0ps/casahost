import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { CasaDeviceHero } from '../components/devices/CasaDeviceHero';
import { normalizeDeviceCapabilities } from '../utils/device-capabilities';
import { OwnerDeviceDto } from '../types/device';

const device: OwnerDeviceDto = {
  id: 201,
  deviceKey: 'device-hero-test',
  displayName: 'Living Room Light',
  deviceType: 'LIGHT',
  propertyId: 1,
  roomId: 10,
  roomName: 'Living Room',
  configurationStatus: 'CONFIGURED',
  operationalState: 'ONLINE',
  technicalCapabilities: ['POWER', 'BRIGHTNESS'],
  canView: true,
  canControl: true,
  allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
  statePayload: JSON.stringify({ state: 'ON', brightness: 80 }),
  latestTelemetry: null,
};

describe('Activity-family device hero styling', () => {
  it('uses the Activity radius and copy inset while allowing content-driven height', async () => {
    await render(<CasaDeviceHero device={device} caps={normalizeDeviceCapabilities(device)} />);
    expect(screen.getByTestId('casa-device-hero')).toHaveStyle({ borderRadius: 19, height: 210, overflow: 'hidden' });
    expect(screen.getByText(device.displayName)).toHaveStyle({ fontSize: 20, color: '#FFFFFF' });
    expect(screen.getByText(device.displayName).props.numberOfLines).toBe(2);
    const background = screen.getByTestId('casa-device-hero-background');
    expect(background.props.resizeMode).toBe('cover');
    expect(background).toHaveStyle({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 });
    const primaryMedia = screen.getByTestId('casa-device-hero-primary-media');
    expect(primaryMedia.props.resizeMode).toBe('contain');
    expect(primaryMedia.props.style).toEqual(expect.arrayContaining([
      expect.objectContaining({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }),
      expect.objectContaining({ transform: [{ scale: 1 }] }),
    ]));
  });

  it('preserves real content and the existing quick power action', async () => {
    const onPowerToggle = jest.fn();
    await render(<CasaDeviceHero device={device} caps={normalizeDeviceCapabilities(device)} propertyName="Family Home" onPowerToggle={onPowerToggle} />);
    expect(screen.getByText('Living Room • Family Home')).toBeTruthy();
    expect(screen.getAllByText('80%').length).toBeGreaterThan(0);
    expect(screen.getByText('Available')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Turn device off'));
    expect(onPowerToggle).toHaveBeenCalledWith(false);
  });
});
