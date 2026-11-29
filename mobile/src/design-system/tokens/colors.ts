/**
 * CASAHOST Owner Mobile — Design Reference V3 Color Tokens
 * 
 * Calibrated against the approved 21-screen Design Reference V3 inventory.
 * Features the signature Casahost Orange accent (#FF5A0A), bright luxury-property
 * canvas surfaces (#F8F9FB), and dark floating navigation capsule (#14161B).
 */

export const colors = {
  // Brand Accents
  primary: '#FF5A0A',
  primarySecondary: '#FF6A00',
  primarySoft: '#FFF4ED',
  primaryPressed: '#E04E07',
  primaryDisabled: '#FFA57A',

  // Canvas & Surfaces
  background: '#F8F9FB',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceSubtle: '#F3F4F6',
  surfaceHighlight: '#EAECEF',

  // Navigation Surfaces
  navDarkBackground: '#10141A',
  navDarkSurface: '#191E26',
  navDarkActive: '#FF5A0A',
  navDarkInactive: 'rgba(255, 255, 255, 0.75)',
  navDarkBorder: '#1E232D',

  // Text Hierarchies
  textPrimary: '#17191D',
  textSecondary: '#717784',
  textMuted: '#9CA3AF',
  textInverse: '#FFFFFF',
  textBrand: '#FF5A0A',

  // Borders & Dividers
  border: '#E6E8EC',
  borderLight: '#F0F2F5',
  borderFocus: '#FF5A0A',
  divider: '#EBECEF',

  // Semantic Status Colors
  success: '#20B15A',
  successSoft: '#EAF8F0',
  successText: '#107E3C',

  warning: '#F59E0B',
  warningSoft: '#FEF7EB',
  warningText: '#B45309',

  danger: '#EF4444',
  dangerSoft: '#FEECEB',
  dangerText: '#B91C1C',

  info: '#3B82F6',
  infoSoft: '#EFF6FF',
  infoText: '#1D4ED8',

  // Semantic Device Palette
  deviceAc: '#0284C7',
  deviceAcSoft: '#E0F2FE',
  deviceLight: '#D97706',
  deviceLightSoft: '#FEF3C7',
  deviceCurtain: '#7C3AED',
  deviceCurtainSoft: '#EDE9FE',
  deviceDoor: '#059669',
  deviceDoorSoft: '#D1FAE5',
  deviceTemperature: '#EA580C',
  deviceTemperatureSoft: '#FFEDD5',
  deviceGas: '#DC2626',
  deviceGasSoft: '#FEE2E2',
  devicePresence: '#0891B2',
  devicePresenceSoft: '#CFFAFE',
  deviceHeating: '#E11D48',
  deviceHeatingSoft: '#FFE4E6',
  deviceFan: '#4F46E5',
  deviceFanSoft: '#EEF2FF',
  deviceOther: '#64748B',
  deviceOtherSoft: '#F1F5F9',

  // Interactive States
  overlay: 'rgba(15, 17, 21, 0.45)',
  shimmerBase: '#E8EAED',
  shimmerHighlight: '#F5F6F8',
} as const;

export type ColorToken = keyof typeof colors;


