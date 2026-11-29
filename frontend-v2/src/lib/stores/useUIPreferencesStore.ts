import { create } from 'zustand';

export type ThemeColorId = 'indigo' | 'purple' | 'blue' | 'teal' | 'orange' | 'red' | 'pink';
export type ThemeMode = 'light' | 'dark' | 'auto';
export type FontFamily = 'Inter' | 'Poppins' | 'Roboto' | 'DM Sans' | 'Montserrat';
export type FontSize = 'sm' | 'md' | 'lg';

export interface ThemeColorDef {
  id: ThemeColorId;
  name: string;
  color: string;
  softBg: string;
  border: string;
  glow: string;
  text: string;
  darkSoftBg: string;
  darkBorder: string;
}

export const THEME_COLOR_PALETTES: Record<ThemeColorId, ThemeColorDef> = {
  indigo: {
    id: 'indigo',
    name: 'Casahost violet',
    color: '#5030FF',
    softBg: '#F3F1FF',
    border: '#DCD5FF',
    glow: 'rgba(80, 48, 255, 0.4)',
    text: '#5030FF',
    darkSoftBg: 'rgba(80, 48, 255, 0.18)',
    darkBorder: 'rgba(80, 48, 255, 0.35)',
  },
  purple: {
    id: 'purple',
    name: 'Purple',
    color: '#8B5CF6',
    softBg: '#F5F3FF',
    border: '#DDD6FE',
    glow: 'rgba(139, 92, 246, 0.4)',
    text: '#8B5CF6',
    darkSoftBg: 'rgba(139, 92, 246, 0.18)',
    darkBorder: 'rgba(139, 92, 246, 0.35)',
  },
  blue: {
    id: 'blue',
    name: 'Blue',
    color: '#3B82F6',
    softBg: '#EFF6FF',
    border: '#BFDBFE',
    glow: 'rgba(59, 130, 246, 0.4)',
    text: '#3B82F6',
    darkSoftBg: 'rgba(59, 130, 246, 0.18)',
    darkBorder: 'rgba(59, 130, 246, 0.35)',
  },
  teal: {
    id: 'teal',
    name: 'Teal',
    color: '#0D9488',
    softBg: '#F0FDFA',
    border: '#99F6E4',
    glow: 'rgba(13, 148, 136, 0.4)',
    text: '#0D9488',
    darkSoftBg: 'rgba(13, 148, 136, 0.18)',
    darkBorder: 'rgba(13, 148, 136, 0.35)',
  },
  orange: {
    id: 'orange',
    name: 'Orange',
    color: '#F97316',
    softBg: '#FFF7ED',
    border: '#FED7AA',
    glow: 'rgba(249, 115, 22, 0.4)',
    text: '#F97316',
    darkSoftBg: 'rgba(249, 115, 22, 0.18)',
    darkBorder: 'rgba(249, 115, 22, 0.35)',
  },
  red: {
    id: 'red',
    name: 'Red',
    color: '#EF4444',
    softBg: '#FEF2F2',
    border: '#FECACA',
    glow: 'rgba(239, 68, 68, 0.4)',
    text: '#EF4444',
    darkSoftBg: 'rgba(239, 68, 68, 0.18)',
    darkBorder: 'rgba(239, 68, 68, 0.35)',
  },
  pink: {
    id: 'pink',
    name: 'Pink',
    color: '#EC4899',
    softBg: '#FDF2F8',
    border: '#FBCFE8',
    glow: 'rgba(236, 72, 153, 0.4)',
    text: '#EC4899',
    darkSoftBg: 'rgba(236, 72, 153, 0.18)',
    darkBorder: 'rgba(236, 72, 153, 0.35)',
  },
};

interface UIPreferencesState {
  themeColor: ThemeColorId;
  themeMode: ThemeMode;
  fontFamily: FontFamily;
  fontSize: FontSize;
  language: string;
  units: string;
  tempUnit: 'C' | 'F';
  defaultProperty: string;
  pushNotifications: boolean;
  emailNotifications: boolean;
  criticalAlerts: boolean;
  energySavingMode: boolean;
  peakHoursAlert: boolean;
  monthlyReport: boolean;

  setThemeColor: (color: ThemeColorId) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setFontFamily: (font: FontFamily) => void;
  setFontSize: (size: FontSize) => void;
  setLanguage: (lang: string) => void;
  setUnits: (units: string) => void;
  setTempUnit: (unit: 'C' | 'F') => void;
  setDefaultProperty: (prop: string) => void;
  setPushNotifications: (enabled: boolean) => void;
  setEmailNotifications: (enabled: boolean) => void;
  setCriticalAlerts: (enabled: boolean) => void;
  setEnergySavingMode: (enabled: boolean) => void;
  setPeakHoursAlert: (enabled: boolean) => void;
  setMonthlyReport: (enabled: boolean) => void;
  resetDefaults: () => void;
  initFromStorage: () => void;
}

const STORAGE_KEY = 'casahost_ui_preferences';

const DEFAULT_STATE = {
  themeColor: 'indigo' as ThemeColorId,
  themeMode: 'light' as ThemeMode,
  fontFamily: 'Inter' as FontFamily,
  fontSize: 'md' as FontSize,
  language: 'English (US)',
  units: 'Metric (°C, kWh, m²)',
  tempUnit: 'C' as const,
  defaultProperty: '',
  pushNotifications: true,
  emailNotifications: true,
  criticalAlerts: true,
  energySavingMode: true,
  peakHoursAlert: true,
  monthlyReport: true,
};

export const useUIPreferencesStore = create<UIPreferencesState>((set, get) => ({
  ...DEFAULT_STATE,

  initFromStorage: () => {
    if (typeof window === 'undefined') return;
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        set({ ...JSON.parse(stored) });
      }
    } catch (e) {
      console.error('Failed to load preferences from localStorage:', e);
    }
  },

  setThemeColor: (color) => {
    set({ themeColor: color });
    saveToStorage(get());
  },
  setThemeMode: (mode) => {
    set({ themeMode: mode });
    saveToStorage(get());
  },
  setFontFamily: (font) => {
    set({ fontFamily: font });
    saveToStorage(get());
  },
  setFontSize: (size) => {
    set({ fontSize: size });
    saveToStorage(get());
  },
  setLanguage: (lang) => {
    set({ language: lang });
    saveToStorage(get());
  },
  setUnits: (units) => {
    set({ units: units });
    saveToStorage(get());
  },
  setTempUnit: (unit) => {
    set({ tempUnit: unit });
    saveToStorage(get());
  },
  setDefaultProperty: (prop) => {
    set({ defaultProperty: prop });
    saveToStorage(get());
  },
  setPushNotifications: (enabled) => {
    set({ pushNotifications: enabled });
    saveToStorage(get());
  },
  setEmailNotifications: (enabled) => {
    set({ emailNotifications: enabled });
    saveToStorage(get());
  },
  setCriticalAlerts: (enabled) => {
    set({ criticalAlerts: enabled });
    saveToStorage(get());
  },
  setEnergySavingMode: (enabled) => {
    set({ energySavingMode: enabled });
    saveToStorage(get());
  },
  setPeakHoursAlert: (enabled) => {
    set({ peakHoursAlert: enabled });
    saveToStorage(get());
  },
  setMonthlyReport: (enabled) => {
    set({ monthlyReport: enabled });
    saveToStorage(get());
  },
  resetDefaults: () => {
    const defaults = {
      themeColor: 'indigo' as ThemeColorId,
      themeMode: 'light' as ThemeMode,
      fontFamily: 'Inter' as FontFamily,
      fontSize: 'md' as FontSize,
      language: 'English (US)',
      units: 'Metric (°C, kWh, m²)',
      tempUnit: 'C' as const,
      defaultProperty: '',
      pushNotifications: true,
      emailNotifications: true,
      criticalAlerts: true,
      energySavingMode: true,
      peakHoursAlert: true,
      monthlyReport: true,
    };
    set(defaults);
    saveToStorage(defaults);
  },
}));

function saveToStorage(state: Partial<UIPreferencesState>) {
  if (typeof window === 'undefined') return;
  try {
    const dataToSave = {
      themeColor: state.themeColor,
      themeMode: state.themeMode,
      fontFamily: state.fontFamily,
      fontSize: state.fontSize,
      language: state.language,
      units: state.units,
      tempUnit: state.tempUnit,
      defaultProperty: state.defaultProperty,
      pushNotifications: state.pushNotifications,
      emailNotifications: state.emailNotifications,
      criticalAlerts: state.criticalAlerts,
      energySavingMode: state.energySavingMode,
      peakHoursAlert: state.peakHoursAlert,
      monthlyReport: state.monthlyReport,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
  } catch (e) {
    console.error('Failed to save preferences to localStorage:', e);
  }
}
