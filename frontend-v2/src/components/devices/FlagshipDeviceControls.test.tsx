import React from 'react';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlagshipDeviceControls, getDeviceQuickControls, QuickControlCard, confirmedCapabilityLabels, confirmedSensorReadings, confirmedStateLabel, type DeviceQuickControl } from './FlagshipDeviceControls';

const commandMock = vi.hoisted(() => ({ execute: vi.fn(), isLoading: false }));
vi.mock('@/hooks/useDeviceCommand', () => ({ useDeviceCommand: () => ({ status: commandMock.isLoading ? 'SENT' : 'IDLE', execute: commandMock.execute, isLoading: commandMock.isLoading, isError: false, isSuccess: false }) }));

beforeEach(() => { commandMock.execute.mockClear(); commandMock.isLoading = false; });
afterEach(() => cleanup());

describe('FlagshipDeviceControls', () => {
  it('M4-QC1/M4-QC2 exposes only controls returned by permission and command data', () => {
    render(<FlagshipDeviceControls device={{ id: 'light-1', name: 'Entry lights', type: 'lighting', roomId: 'room-1', status: 'online', properties: { power: 'ON' }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF'] } }} />);
    expect(screen.getByRole('switch', { name: 'Entry lights power' })).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('M4-QC3/M4-QC4 omits unsupported range and option controls without engineering placeholders', () => {
    render(<FlagshipDeviceControls device={{ id: 'air-1', name: 'Suite climate', type: 'hvac', roomId: 'room-1', status: 'online', properties: { targetTemperature: 22 }, permissions: { canView: true, canControl: true, allowedCommands: ['SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] } }} />);
    expect(screen.queryByText('Range unavailable')).toBeNull();
    expect(screen.queryByText('Options unavailable')).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('M4-QC5/M4-QC6/M4-QC7/M4-QC8 renders exact HVAC capability choices', () => {
    const device = { id: 'air-2', name: 'Guest climate', type: 'hvac' as const, roomId: 'room-1', status: 'online' as const, properties: { power: 'ON', targetTemperature: 22, targetTemperatureRange: { min: 16, max: 30, step: 1 }, mode: 'COOL', modeOptions: ['COOL', 'HEAT'], fan: 'AUTO', fanOptions: ['AUTO', 'HIGH'] }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] } };
    expect(getDeviceQuickControls(device)).toHaveLength(4);
    render(<FlagshipDeviceControls device={device} />);
    expect(screen.getByRole('button', { name: 'Quick control' })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('Range unavailable')).toBeNull();
  });

  it('M4-QC9/M4-QC10/M4-QC11/M4-QC12 switches HVAC controls through the Radix menu without executing a command', () => {
    const device = { id: 'air-nested', name: 'Nested climate', type: 'hvac' as const, roomId: 'room-1', status: 'online' as const, properties: { power: 'ON', targetTemperature: 22, mode: 'COOL', fan: 'AUTO', capabilities: { targetTemperatureRange: { min: 16, max: 30, step: 1 }, modeOptions: ['COOL', 'HEAT'], fanOptions: ['AUTO', 'HIGH'] } }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] } };
    expect(getDeviceQuickControls(device).map((control) => control.label)).toEqual(['Power', 'Temperature', 'Mode', 'Fan speed']);
    function Harness() {
      const [selected, setSelected] = useState<DeviceQuickControl['id']>('power');
      return <FlagshipDeviceControls device={device} selectedControlId={selected} onSelectedControlChange={setSelected} />;
    }
    render(<Harness />);
    const openMenu = () => fireEvent.pointerDown(screen.getByRole('button', { name: 'Quick control' }), { button: 0, ctrlKey: false });
    openMenu();
    expect(screen.getByRole('menuitem', { name: /Power/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Temperature' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Mode' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Fan speed' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Temperature' }));
    expect(screen.getByRole('button', { name: 'Raise target' })).toBeTruthy();
    expect(commandMock.execute).not.toHaveBeenCalled();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mode' }));
    expect(screen.getByRole('combobox', { name: 'Nested climate mode' })).toBeTruthy();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Fan speed' }));
    expect(screen.getByRole('combobox', { name: 'Nested climate fan' })).toBeTruthy();
  });

  it('M4-QC13/M4-QC14/M4-QC15/M4-QC16 keeps lighting and curtain controls truthful and stable', () => {
    const lighting = { id: 'light-bright', name: 'Hall light', type: 'lighting' as const, roomId: 'room-1', status: 'online' as const, properties: { power: 'OFF', brightness: 40, capabilities: { brightnessRange: { min: 0, max: 100, step: 5 } } }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_BRIGHTNESS'] } };
    const curtain = { id: 'curtain-1', name: 'Suite curtain', type: 'curtain' as const, roomId: 'room-1', status: 'online' as const, properties: { position: 35, positionRange: { min: 0, max: 100, step: 1 } }, permissions: { canView: true, canControl: true, allowedCommands: ['SET_POSITION', 'OPEN', 'CLOSE'] } };
    expect(getDeviceQuickControls(lighting).map((control) => control.label)).toEqual(['Power', 'Brightness']);
    expect(getDeviceQuickControls(curtain).map((control) => control.label)).toEqual(['Open / Close', 'Position']);
    const { rerender } = render(<FlagshipDeviceControls device={lighting} selectedControlId="brightness" />);
    expect(screen.getByRole('slider', { name: 'Hall light SET_BRIGHTNESS' })).toBeTruthy();
    rerender(<FlagshipDeviceControls device={curtain} selectedControlId="position" />);
    expect(screen.getByRole('slider', { name: 'Suite curtain SET_POSITION' })).toBeTruthy();
    rerender(<FlagshipDeviceControls device={curtain} selectedControlId="openClose" />);
    expect(screen.getByRole('switch', { name: 'Suite curtain open or close' })).toBeTruthy();
    rerender(<QuickControlCard device={curtain} />);
    expect(screen.getByRole('article')).not.toHaveClass('min-h-[176px]');
    expect(screen.getByRole('article')).toHaveClass('p-3.5');
    expect(screen.queryByText('Information unavailable')).toBeNull();
  });

  it('uses the reference-density control treatment inside natural-height room cards', () => {
    const device = { id: 'air-room-card', name: 'Room climate', type: 'hvac' as const, roomId: 'room-1', status: 'online' as const, properties: { power: 'ON', targetTemperature: 22, mode: 'COOL', fan: 'AUTO' }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] } };
    render(<QuickControlCard device={device} />);
    expect(screen.getByRole('article', { name: 'Controls for Room climate' })).toBeTruthy();
    expect(screen.getByLabelText('Room climate primary control')).toBeTruthy();
    expect(screen.getByLabelText('Room climate additional controls')).toBeTruthy();
    expect(screen.getAllByLabelText('Controls for Room climate')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Raise target' })).toHaveClass('w-8');
    expect(screen.getByRole('combobox', { name: 'Room climate mode' })).toHaveClass('h-9');
    expect(screen.getByRole('combobox', { name: 'Room climate fan' })).toHaveClass('h-9');
  });

  it('M4-QC17/M4-QC18 re-enables the opposite power action after confirmed state changes', () => {
    const base = { id: 'light-toggle', name: 'Entry light', type: 'lighting' as const, roomId: 'room-1', status: 'online' as const, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF'] } };
    const { rerender } = render(<FlagshipDeviceControls device={{ ...base, properties: { power: 'ON' } }} />);
    expect(screen.getByRole('switch', { name: 'Entry light power' }).getAttribute('disabled')).toBeNull();
    rerender(<FlagshipDeviceControls device={{ ...base, properties: { power: 'OFF' } }} />);
    expect(screen.getByRole('switch', { name: 'Entry light power' }).getAttribute('disabled')).toBeNull();
  });

  it('M4-QC19 shows compact pending feedback without changing the control surface height', () => {
    commandMock.isLoading = true;
    render(<FlagshipDeviceControls device={{ id: 'pending-light', name: 'Pending light', type: 'lighting', roomId: 'room-1', status: 'online', properties: { power: 'ON' }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF'] } }} />);
    expect(screen.getByText('Updating…')).toHaveClass('sr-only');
    expect(screen.getByLabelText('Controls for Pending light')).toHaveClass('rounded-lg');
  });

  it('M4-QC20 groups curtain and door actions while retaining allowed-command gating', () => {
    const curtain = { id: 'curtain-group', name: 'Curtain', type: 'curtain' as const, roomId: 'room-1', status: 'online' as const, properties: {}, permissions: { canView: true, canControl: true, allowedCommands: ['OPEN'] } };
    const door = { id: 'door-group', name: 'Door', type: 'smart_lock' as const, roomId: 'room-1', status: 'online' as const, properties: { power: 'LOCKED' }, permissions: { canView: true, canControl: true, allowedCommands: ['LOCK', 'UNLOCK'] } };
    expect(getDeviceQuickControls(curtain).map((control) => control.label)).toEqual(['Open / Close']);
    expect(getDeviceQuickControls(door).map((control) => control.label)).toEqual(['Lock / Unlock']);
    render(<FlagshipDeviceControls device={door} selectedControlId="lockUnlock" />);
    expect(screen.getByRole('button', { name: 'Lock' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('keeps offline devices details-only instead of advertising unusable quick controls', () => {
    const offline = { id: 'offline-light', name: 'Offline light', type: 'lighting' as const, roomId: 'room-1', status: 'offline' as const, properties: { power: 'ON' }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF'] } };
    expect(getDeviceQuickControls(offline)).toEqual([]);
    render(<FlagshipDeviceControls device={offline} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText('No direct controls')).toBeTruthy();
  });

  it('renders every supported capability directly when the compact surface is configured for rows', () => {
    const device = { id: 'air-all', name: 'All controls climate', type: 'hvac' as const, roomId: 'room-1', status: 'online' as const, properties: { targetTemperature: 22, targetTemperatureRange: { min: 16, max: 30, step: 1 }, mode: 'COOL', modeOptions: ['COOL', 'HEAT'], fan: 'AUTO', fanOptions: ['AUTO', 'HIGH'] }, permissions: { canView: true, canControl: true, allowedCommands: ['SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] } };
    render(<FlagshipDeviceControls device={device} compact renderAll showPicker={false} />);
    expect(screen.getByRole('button', { name: 'Raise target' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'All controls climate mode' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'All controls climate fan' })).toBeTruthy();
  });

  it('renders curtain controls in the all-controls list without missing-key warnings', () => {
    const curtain = { id: 'curtain-all', name: 'All controls curtain', type: 'curtain' as const, roomId: 'room-1', status: 'online' as const, properties: { position: 35, positionRange: { min: 0, max: 100, step: 1 } }, permissions: { canView: true, canControl: true, allowedCommands: ['OPEN', 'CLOSE', 'SET_POSITION'] } };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { rerender } = render(<FlagshipDeviceControls device={curtain} compact renderAll showPicker={false} />);

    expect(screen.getByRole('switch', { name: 'All controls curtain open or close' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'All controls curtain SET_POSITION' })).toBeTruthy();
    const smartLock = { id: 'lock-all', name: 'All controls lock', type: 'smart_lock' as const, roomId: 'room-1', status: 'online' as const, properties: { power: 'LOCKED' }, permissions: { canView: true, canControl: true, allowedCommands: ['LOCK', 'UNLOCK'] } };
    rerender(<FlagshipDeviceControls device={smartLock} compact renderAll showPicker={false} />);
    expect(screen.getByRole('button', { name: 'Lock' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeTruthy();
    expect(consoleError).not.toHaveBeenCalledWith(expect.stringContaining('Each child in a list should have a unique'));
    consoleError.mockRestore();
  });

  it('shares pending state across grouped actions so the opposite action is disabled', () => {
    commandMock.isLoading = true;
    const curtain = { id: 'curtain-pending', name: 'Pending curtain', type: 'curtain' as const, roomId: 'room-1', status: 'online' as const, properties: {}, permissions: { canView: true, canControl: true, allowedCommands: ['OPEN', 'CLOSE'] } };
    render(<FlagshipDeviceControls device={curtain} selectedControlId="openClose" />);
    expect(screen.getByRole('button', { name: 'Open' })).toHaveAttribute('disabled');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('disabled');
    expect(screen.getByText('Updating…')).toHaveClass('sr-only');
  });

  it('routes the latest curtain toggle intent through one command tracker', () => {
    const curtain = { id: 'curtain-latest', name: 'Latest curtain', type: 'curtain' as const, roomId: 'room-1', status: 'online' as const, properties: { position: 100 }, permissions: { canView: true, canControl: true, allowedCommands: ['OPEN', 'CLOSE'] } };
    render(<FlagshipDeviceControls device={curtain} selectedControlId="openClose" />);
    fireEvent.click(screen.getByRole('switch', { name: 'Latest curtain open or close' }));
    expect(commandMock.execute).toHaveBeenCalledWith({}, 'CLOSE');
  });

  it('normalizes real sensor telemetry for gas and humidity without placeholders', () => {
    const gas = { id: 'gas-1', name: 'Kitchen gas sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { telemetry: { gasLevelPercent: { value: 18 } } }, capabilities: ['READ_GAS'], permissions: { canView: true, canControl: false, allowedCommands: [] } };
    const climate = { id: 'humidity-1', name: 'Climate sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { state: { temperature: 23 }, telemetry: { humidity: 47 } }, capabilities: ['READ_TEMPERATURE', 'READ_HUMIDITY'], permissions: { canView: true, canControl: false, allowedCommands: [] } };
    expect(confirmedStateLabel(gas)).toBe('Gas level 18%');
    expect(confirmedStateLabel(climate)).toBe('Temperature 23° · Humidity 47%');
    expect(confirmedSensorReadings(climate)).toEqual([{ label: 'Temperature', value: '23°' }, { label: 'Humidity', value: '47%' }]);
    expect(confirmedCapabilityLabels(climate)).toEqual(['Temperature', 'Humidity']);
    render(<FlagshipDeviceControls device={gas} compact renderAll showPicker={false} />);
    expect(screen.getByText('Gas level')).toBeTruthy();
  });

  it('accepts backend capability aliases while keeping controls permission-gated', () => {
    const device = { id: 'air-alias', name: 'Alias climate', type: 'hvac' as const, roomId: 'room-1', status: 'online' as const, properties: { targetTemperature: 22, temperatureRange: { min: 16, max: 30, step: 1 }, mode: 'COOL', modes: ['COOL', 'HEAT'], fanSpeed: 'AUTO', fanSpeeds: ['AUTO', 'HIGH'] }, capabilities: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'], permissions: { canView: true, canControl: true, allowedCommands: ['POWER', 'TEMPERATURE', 'MODE', 'FAN_SPEED'] } };
    expect(getDeviceQuickControls(device).map((control) => control.label)).toEqual(['Power', 'Temperature', 'Mode', 'Fan speed']);
    render(<FlagshipDeviceControls device={device} compact renderAll showPicker={false} />);
    expect(screen.getByRole('button', { name: 'Raise target' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Alias climate mode' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Alias climate fan' })).toBeTruthy();
  });

  it('uses the published device command bounds when the owner payload omits metadata', () => {
    const device = { id: 'air-contract', name: 'Contract climate', type: 'hvac' as const, roomId: 'room-1', status: 'online' as const, properties: { targetTemperature: 22, mode: 'COOL', fanSpeed: 'AUTO' }, permissions: { canView: true, canControl: true, allowedCommands: ['TURN_ON', 'TURN_OFF', 'SET_TEMPERATURE', 'SET_MODE', 'SET_FAN_SPEED'] } };
    expect(getDeviceQuickControls(device).map((control) => control.label)).toEqual(['Power', 'Temperature', 'Mode', 'Fan speed']);
    render(<FlagshipDeviceControls device={device} compact renderAll showPicker={false} />);
    expect(screen.getByRole('button', { name: 'Raise target' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Contract climate mode' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Contract climate fan' })).toBeTruthy();
  });

  it('renders boolean gas, presence, and smoke telemetry as confirmed readings', () => {
    const gas = { id: 'gas-boolean', name: 'Kitchen gas sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { telemetry: { gasDetected: true } }, capabilities: ['READ_GAS'], permissions: { canView: true, canControl: false, allowedCommands: [] } };
    const presence = { id: 'presence-boolean', name: 'Entry presence', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { telemetry: { presenceDetected: false } }, capabilities: ['READ_PRESENCE'], permissions: { canView: true, canControl: false, allowedCommands: [] } };
    const smoke = { id: 'smoke-boolean', name: 'Hall smoke sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { telemetry: { smokeDetected: false } }, capabilities: ['READ_SMOKE'], permissions: { canView: true, canControl: false, allowedCommands: [] } };
    expect(confirmedStateLabel(gas)).toBe('Gas status Detected');
    expect(confirmedStateLabel(presence)).toBe('Presence Clear');
    expect(confirmedStateLabel(smoke)).toBe('Smoke Normal');
  });

  it('keeps ppm units and falls through invalid top-level values to nested telemetry', () => {
    const gas = { id: 'gas-ppm', name: 'Gas sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { gasLevelPpm: 420 }, permissions: { canView: true, canControl: false, allowedCommands: [] } };
    const humidity = { id: 'humidity-nested', name: 'Humidity sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: { humidity: null, telemetry: { humidity: { value: 48 } } }, permissions: { canView: true, canControl: false, allowedCommands: [] } };
    expect(confirmedStateLabel(gas)).toBe('Gas level 420 ppm');
    expect(confirmedSensorReadings(humidity)).toEqual([{ label: 'Humidity', value: '48%' }]);
  });

  it('does not present sensor capabilities as readings when telemetry is unavailable', () => {
    const sensor = { id: 'sensor-empty', name: 'Entry sensor', type: 'sensor' as const, roomId: 'room-1', status: 'online' as const, properties: {}, capabilities: ['READ_GAS', 'READ_HUMIDITY'], permissions: { canView: true, canControl: false, allowedCommands: [] } };
    render(<FlagshipDeviceControls device={sensor} compact renderAll showPicker={false} />);
    expect(screen.getByText('Current reading unavailable')).toBeTruthy();
    expect(screen.queryByText('Gas level')).toBeNull();
    expect(screen.queryByText('Humidity')).toBeNull();
  });
});
