import React from 'react';
import { render, screen } from '@testing-library/react';
import { PropertyDeviceMarker } from '../PropertyDeviceMarker';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import * as useDevicesHook from '@/hooks/useDevices';
import * as usePermissionsHook from '@/hooks/usePermissions';

vi.mock('@/hooks/useDevices', () => ({
  useDevice: vi.fn(),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: vi.fn(),
}));

describe('PropertyDeviceMarker', () => {
  const mockUseDevice = vi.mocked(useDevicesHook.useDevice);
  const mockUsePermissions = vi.mocked(usePermissionsHook.usePermissions);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders correctly when online and authorized', () => {
    mockUseDevice.mockReturnValue({
      data: { id: 'dev-1', name: 'Lock', status: 'online', properties: {} },
      isLoading: false,
    } as any);

    mockUsePermissions.mockReturnValue({
      canViewDevice: () => true,
    } as any);

    const { container } = render(
      <PropertyDeviceMarker deviceId="dev-1" icon="shield" position={{ top: '0', left: '0' }} />
    );

    // It should render and NOT have motion-safe:animate-pulse
    expect(container.firstChild).toBeInTheDocument();
    expect(container.firstChild).not.toHaveClass('motion-safe:animate-pulse');
  });

  it('renders offline visual state but remains visible if offline and authorized', () => {
    mockUseDevice.mockReturnValue({
      data: { id: 'dev-1', name: 'Lock', status: 'offline', properties: {} },
      isLoading: false,
    } as any);

    mockUsePermissions.mockReturnValue({
      canViewDevice: () => true,
      canControlDevice: () => false,
    } as any);

    const { container } = render(
      <PropertyDeviceMarker deviceId="dev-1" icon="shield" position={{ top: '0', left: '0' }} />
    );

    expect(container.firstChild).toBeInTheDocument();
    // It should pulse and turn red
    expect(container.firstChild).toHaveClass('motion-safe:animate-pulse');
    expect(container.firstChild).toHaveClass('border-red-200');
  });

  it('returns null (disappears) if user lacks permission', () => {
    mockUseDevice.mockReturnValue({
      data: { id: 'dev-1', name: 'Lock', status: 'online', properties: {} },
      isLoading: false,
    } as any);

    mockUsePermissions.mockReturnValue({
      canViewDevice: () => false, // REVOKED!
    } as any);

    const { container } = render(
      <PropertyDeviceMarker deviceId="dev-1" icon="shield" position={{ top: '0', left: '0' }} />
    );

    expect(container.firstChild).toBeNull();
  });
});
