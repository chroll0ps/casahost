/**
 * CASAHOST Owner Mobile — Spacing & Layout Tokens
 * 
 * Consistent 4px/8px modular scale calibrated against V3 reference cards and screens.
 */

export const spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  huge: 40,
  massive: 48,

  // Semantic Insets & Dimensions
  screenHorizontal: 16,
  cardPaddingCompact: 12,
  cardPaddingBase: 16,
  cardPaddingRelaxed: 20,
  sectionGap: 24,
  itemGap: 12,
  touchTargetMin: 44,
  floatingNavClearance: 100, // Bottom clearance so scrollable content doesn't hide behind floating nav
} as const;

export type SpacingToken = keyof typeof spacing;

