import { useAppStore } from '../state/app-store';

describe('AppStore (Zustand)', () => {
  beforeEach(() => {
    useAppStore.getState().resetState();
  });

  it('initializes with null selectedPropertyId and default settings', () => {
    const state = useAppStore.getState();
    expect(state.selectedPropertyId).toBeNull();
    expect(state.temperatureUnit).toBe('celsius');
    expect(state.isDarkMode).toBe(false);
    expect(state.isBootstrapped).toBe(false);
  });

  it('updates selectedPropertyId', () => {
    useAppStore.getState().setSelectedPropertyId(101);
    expect(useAppStore.getState().selectedPropertyId).toBe(101);

    useAppStore.getState().setSelectedPropertyId(null);
    expect(useAppStore.getState().selectedPropertyId).toBeNull();
  });

  it('updates temperatureUnit preference', () => {
    useAppStore.getState().setTemperatureUnit('fahrenheit');
    expect(useAppStore.getState().temperatureUnit).toBe('fahrenheit');
  });

  it('updates darkMode preference', () => {
    useAppStore.getState().setDarkMode(true);
    expect(useAppStore.getState().isDarkMode).toBe(true);
  });

  it('resets state on logout', () => {
    useAppStore.getState().setSelectedPropertyId(50);
    useAppStore.getState().setDarkMode(true);
    useAppStore.getState().setBootstrapped(true);

    useAppStore.getState().resetState();

    const state = useAppStore.getState();
    expect(state.selectedPropertyId).toBeNull();
    expect(state.isDarkMode).toBe(false);
    expect(state.isBootstrapped).toBe(false);
  });
});

