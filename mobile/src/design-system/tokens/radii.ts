/**
 * CASAHOST Owner Mobile — Corner Radii Tokens
 * 
 * Defines the subtle, premium curves characteristic of the CASAHOST luxury design language.
 */

export const radii = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  pill: 9999,
  full: 9999,

  // Semantic Component Radii
  button: 12,
  buttonPill: 9999,
  card: 16,
  cardProminent: 20,
  input: 12,
  chip: 9999,
  sheetTop: 24,
  floatingNav: 32,
} as const;

export type RadiiToken = keyof typeof radii;

