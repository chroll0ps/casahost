/**
 * CASAHOST Owner Mobile — Component Sizing Tokens
 */

export const sizing = {
  // Heights
  buttonSm: 36,
  buttonBase: 48,
  buttonLg: 54,

  inputSm: 40,
  inputBase: 48,

  chipSm: 26,
  chipBase: 32,

  headerHeight: 56,
  bottomNavHeight: 64,

  // Icon Dimensions
  iconXs: 16,
  iconSm: 20,
  iconBase: 24,
  iconLg: 28,
  iconXl: 32,

  // Indicators
  statusDot: 8,
  avatarSm: 32,
  avatarBase: 44,
  avatarLg: 56,
} as const;

export type SizingToken = keyof typeof sizing;

