/**
 * CASAHOST Owner Mobile — Application UI State (Zustand)
 * 
 * Manages client-only UI state: active property selection, UI preferences,
 * and bootstrap readiness. Server entities (properties, devices, guests) are owned
 * strictly by TanStack Query and are NEVER duplicated here.
 */

import { create } from 'zustand';

export type TemperatureUnit = 'celsius' | 'fahrenheit';

export interface AppState {
  // Selected Property Context
  selectedPropertyId: number | null;
  setSelectedPropertyId: (id: number | null) => void;

  // UI Presentation Preferences
  temperatureUnit: TemperatureUnit;
  setTemperatureUnit: (unit: TemperatureUnit) => void;
  isDarkMode: boolean;
  setDarkMode: (enabled: boolean) => void;

  // Application Lifecycle
  isBootstrapped: boolean;
  setBootstrapped: (ready: boolean) => void;

  // Reset local state on logout
  resetState: () => void;
}

const initialState = {
  selectedPropertyId: null,
  temperatureUnit: 'celsius' as TemperatureUnit,
  isDarkMode: false,
  isBootstrapped: false,
};

export const useAppStore = create<AppState>((set) => ({
  ...initialState,

  setSelectedPropertyId: (id) => set({ selectedPropertyId: id }),
  setTemperatureUnit: (unit) => set({ temperatureUnit: unit }),
  setDarkMode: (enabled) => set({ isDarkMode: enabled }),
  setBootstrapped: (ready) => set({ isBootstrapped: ready }),

  resetState: () => set(initialState),
}));

/**
 * Resolves the active property selection based on Senior Mandate #3:
 * - 0 properties: returns null (empty state)
 * - 1 property: auto-selects it
 * - 2+ properties: retains explicit user selection, or returns null if not selected yet
 */
export function resolveEffectivePropertyId(
  currentSelectedId: number | null,
  properties: { id: number }[] | undefined
): number | null {
  if (!properties || properties.length === 0) return null;
  if (properties.length === 1) return properties[0].id;
  if (currentSelectedId != null && properties.some((p) => p.id === currentSelectedId)) {
    return currentSelectedId;
  }
  return null;
}

