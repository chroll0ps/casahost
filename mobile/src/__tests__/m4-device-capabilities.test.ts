import {
  normalizeDeviceCapabilities,
  CONTRACT_AC_TEMP_RANGE,
  CONTRACT_AC_MODES,
  CONTRACT_AC_FAN_SPEEDS,
  CONTRACT_BRIGHTNESS_RANGE,
  CONTRACT_POSITION_RANGE,
  applyOptimisticDeviceCapabilities,
} from '../utils/device-capabilities';
import {
  getDeviceQuickControls,
  getDefaultQuickControl,
} from '../utils/quick-controls-registry';
import { OwnerDeviceDto } from '../types/device';

describe('M4 Device Capabilities & Contracts', () => {
  const mockAcDevice: OwnerDeviceDto = {
    id: 101,
    deviceKey: 'DEV-AC-01',
    displayName: 'Master AC',
    deviceType: 'AIR_CONDITIONER',
    propertyId: 1,
    roomId: 5,
    roomName: 'Master Bedroom',
    configurationStatus: 'CONFIGURED',
    operationalState: 'ONLINE',
    technicalCapabilities: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'],
    canView: true,
    canControl: true,
    allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'],
    statePayload: JSON.stringify({ power: true, temperature: 22.0, mode: 'COOL', fanSpeed: 'AUTO' }),
    latestTelemetry: JSON.stringify({ ambientTemperature: 23.5, humidity: 48 }),
  };

  const mockLightDevice: OwnerDeviceDto = {
    id: 102,
    deviceKey: 'DEV-LIGHT-01',
    displayName: 'Ceiling Chandelier',
    deviceType: 'LIGHT',
    propertyId: 1,
    roomId: 5,
    roomName: 'Master Bedroom',
    configurationStatus: 'CONFIGURED',
    operationalState: 'ONLINE',
    technicalCapabilities: ['POWER', 'BRIGHTNESS'],
    canView: true,
    canControl: true,
    allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'],
    statePayload: JSON.stringify({ state: 'ON', brightness: 75 }),
    latestTelemetry: null,
  };

  const mockCurtainDevice: OwnerDeviceDto = {
    id: 103,
    deviceKey: 'DEV-CURTAIN-01',
    displayName: 'Balcony Blinds',
    deviceType: 'CURTAIN',
    propertyId: 1,
    roomId: 5,
    roomName: 'Master Bedroom',
    configurationStatus: 'CONFIGURED',
    operationalState: 'ONLINE',
    technicalCapabilities: ['OPEN', 'CLOSE', 'SET_POSITION'],
    canView: true,
    canControl: true,
    allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'],
    statePayload: JSON.stringify({ level: 100 }),
    latestTelemetry: null,
  };

  const mockLockDevice: OwnerDeviceDto = {
    id: 104,
    deviceKey: 'DEV-LOCK-01',
    displayName: 'Main Entrance Lock',
    deviceType: 'DOOR_LOCK',
    propertyId: 1,
    roomId: null,
    roomName: 'Foyer',
    configurationStatus: 'CONFIGURED',
    operationalState: 'ONLINE',
    technicalCapabilities: ['LOCK', 'UNLOCK'],
    canView: true,
    canControl: true,
    allowedCommands: ['LOCK', 'UNLOCK'],
    statePayload: JSON.stringify({ locked: true }),
    latestTelemetry: JSON.stringify({ battery: 90 }),
  };

  it('verifies AC temperature contract: min 16.0, max 30.0, step 1.0', () => {
    expect(CONTRACT_AC_TEMP_RANGE.min).toBe(16.0);
    expect(CONTRACT_AC_TEMP_RANGE.max).toBe(30.0);
    expect(CONTRACT_AC_TEMP_RANGE.step).toBe(1.0);
    expect(CONTRACT_AC_TEMP_RANGE.unit).toBe('°C');
  });

  it('verifies AC modes: COOL, HEAT, AUTO, FAN and asserts ZERO Dry mode', () => {
    const modeValues = CONTRACT_AC_MODES.map((m) => m.value);
    expect(modeValues).toEqual(['COOL', 'HEAT', 'AUTO', 'FAN']);
    expect(modeValues).not.toContain('DRY');
  });

  it('verifies AC fan speeds: AUTO, LOW, MEDIUM, HIGH and asserts ZERO Turbo speed', () => {
    const fanValues = CONTRACT_AC_FAN_SPEEDS.map((f) => f.value);
    expect(fanValues).toEqual(['AUTO', 'LOW', 'MEDIUM', 'HIGH']);
    expect(fanValues).not.toContain('TURBO');
  });

  it('verifies Light brightness range is 0 to 100%', () => {
    expect(CONTRACT_BRIGHTNESS_RANGE.min).toBe(0);
    expect(CONTRACT_BRIGHTNESS_RANGE.max).toBe(100);
  });

  it('verifies Curtain position range is 0 to 100% and does not support STOP', () => {
    expect(CONTRACT_POSITION_RANGE.min).toBe(0);
    expect(CONTRACT_POSITION_RANGE.max).toBe(100);
    const caps = normalizeDeviceCapabilities(mockCurtainDevice);
    expect(caps.canOpen).toBe(true);
    expect(caps.canClose).toBe(true);
    // Explicitly verify no STOP capability in normalized capabilities
    expect((caps as unknown as Record<string, unknown>).canStop).toBeUndefined();
  });

  it('normalizes AC device capabilities truthfully', () => {
    const caps = normalizeDeviceCapabilities(mockAcDevice);
    expect(caps.hasPower).toBe(true);
    expect(caps.isOn).toBe(true);
    expect(caps.hasTemperature).toBe(true);
    expect(caps.targetTemperature).toBe(22.0);
    expect(caps.ambientTemperature).toBe(23.5);
    expect(caps.currentMode).toBe('COOL');
    expect(caps.currentFanSpeed).toBe('AUTO');
    expect(caps.stateSummary).toContain('22°C • Cool');
  });

  it('normalizes Light device capabilities truthfully', () => {
    const caps = normalizeDeviceCapabilities(mockLightDevice);
    expect(caps.hasPower).toBe(true);
    expect(caps.isOn).toBe(true);
    expect(caps.hasBrightness).toBe(true);
    expect(caps.currentBrightness).toBe(75);
    expect(caps.stateSummary).toBe('75%');
  });

  it('normalizes Door Lock device capabilities truthfully', () => {
    const caps = normalizeDeviceCapabilities(mockLockDevice);
    expect(caps.hasLockUnlock).toBe(true);
    expect(caps.isLocked).toBe(true);
    expect(caps.canLock).toBe(true);
    expect(caps.canUnlock).toBe(true);
    expect(caps.stateSummary).toBe('Locked');
  });

  it('keeps the confirmed capability object unchanged while displaying a pending command projection', () => {
    const confirmed = normalizeDeviceCapabilities(mockCurtainDevice);
    const pending = applyOptimisticDeviceCapabilities(confirmed, [
      { capabilityCode: 'SET_POSITION', parameters: { position: 20 } },
      { capabilityCode: 'SET_POSITION', parameters: { position: 70 } },
    ]);

    expect(confirmed.currentPosition).toBeNull();
    expect(pending.currentPosition).toBe(70);
    expect(pending.stateSummary).toBe('70%');
    expect(normalizeDeviceCapabilities(mockCurtainDevice).currentPosition).toBeNull();
  });

  it('returns switchable quick control options based on supported capabilities', () => {
    const acCaps = normalizeDeviceCapabilities(mockAcDevice);
    const acControls = getDeviceQuickControls(mockAcDevice, acCaps);
    expect(acControls.map((c) => c.type)).toEqual(['power', 'temperature', 'mode', 'fan']);

    const lightCaps = normalizeDeviceCapabilities(mockLightDevice);
    const lightControls = getDeviceQuickControls(mockLightDevice, lightCaps);
    expect(lightControls.map((c) => c.type)).toEqual(['power', 'brightness']);

    const lockCaps = normalizeDeviceCapabilities(mockLockDevice);
    const lockControls = getDeviceQuickControls(mockLockDevice, lockCaps);
    expect(lockControls.map((c) => c.type)).toEqual(['lock_unlock']);
  });

  it('returns appropriate default quick control per device type', () => {
    const acCaps = normalizeDeviceCapabilities(mockAcDevice);
    expect(getDefaultQuickControl(mockAcDevice, acCaps)).toBe('temperature');

    const lightCaps = normalizeDeviceCapabilities(mockLightDevice);
    expect(getDefaultQuickControl(mockLightDevice, lightCaps)).toBe('power');

    const curtainCaps = normalizeDeviceCapabilities(mockCurtainDevice);
    expect(getDefaultQuickControl(mockCurtainDevice, curtainCaps)).toBe('curtain_open_close');

    const lockCaps = normalizeDeviceCapabilities(mockLockDevice);
    expect(getDefaultQuickControl(mockLockDevice, lockCaps)).toBe('lock_unlock');
  });
});
