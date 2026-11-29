/**
 * CASAHOST Owner Mobile — Typography Tokens
 * 
 * Provides semantic typography roles rather than arbitrary inline styles.
 * Uses native system fonts (San Francisco on iOS, Roboto on Android) calibrated
 * to faithfully match the compact, luxury-enterprise typography of Design Reference V3.
 */

import { Platform, TextStyle } from 'react-native';

const fontFamily = Platform.select({
  ios: 'System',
  android: 'Roboto',
  default: 'System',
});

export const typography = {
  fontFamily: {
    regular: fontFamily,
    medium: fontFamily,
    semiBold: fontFamily,
    bold: fontFamily,
  },

  // Headings & Displays
  display: {
    fontFamily,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
    letterSpacing: -0.6,
  } as TextStyle,

  screenHeading: {
    fontFamily,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.4,
  } as TextStyle,

  sectionHeading: {
    fontFamily,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: -0.2,
  } as TextStyle,

  cardHeading: {
    fontFamily,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.1,
  } as TextStyle,

  // Body & Content
  bodyMedium: {
    fontFamily,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
  } as TextStyle,

  body: {
    fontFamily,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400',
  } as TextStyle,

  secondary: {
    fontFamily,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
  } as TextStyle,

  caption: {
    fontFamily,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
    letterSpacing: 0.1,
  } as TextStyle,

  // Metrics & KPIs
  metric: {
    fontFamily,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.5,
  } as TextStyle,

  // Actionable & Controls
  button: {
    fontFamily,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: -0.1,
  } as TextStyle,

  chip: {
    fontFamily,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  } as TextStyle,

  navLabel: {
    fontFamily,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '500',
  } as TextStyle,
} as const;

export type TypographyRole = keyof typeof typography;

