import { colors } from '../design-system/tokens/colors';
import { typography } from '../design-system/tokens/typography';
import { spacing } from '../design-system/tokens/spacing';
import { sizing } from '../design-system/tokens/sizing';
import { radii } from '../design-system/tokens/radii';

describe('Design Reference V3 Tokens', () => {
  it('defines signature Casahost Orange colors', () => {
    expect(colors.primary).toBe('#FF5A0A');
    expect(colors.primarySoft).toBe('#FFF4ED');
    expect(colors.navDarkBackground).toBe('#10141A');
    expect(colors.textPrimary).toBe('#17191D');
    expect(colors.textSecondary).toBe('#717784');
  });

  it('provides complete semantic status colors', () => {
    expect(colors.success).toBe('#20B15A');
    expect(colors.warning).toBe('#F59E0B');
    expect(colors.danger).toBe('#EF4444');
    expect(colors.info).toBe('#3B82F6');
  });

  it('defines structured typography roles', () => {
    expect(typography.display.fontSize).toBe(32);
    expect(typography.screenHeading.fontSize).toBe(24);
    expect(typography.sectionHeading.fontSize).toBe(18);
    expect(typography.cardHeading.fontSize).toBe(16);
    expect(typography.body.fontSize).toBe(14);
    expect(typography.caption.fontSize).toBe(11);
  });

  it('defines calibrated spacing and layout metrics', () => {
    expect(spacing.screenHorizontal).toBe(16);
    expect(spacing.cardPaddingBase).toBe(16);
    expect(spacing.cardPaddingCompact).toBe(12);
    expect(spacing.touchTargetMin).toBe(44);
    expect(spacing.floatingNavClearance).toBeGreaterThanOrEqual(96);
  });

  it('defines standard sizing and radii', () => {
    expect(sizing.buttonBase).toBe(48);
    expect(sizing.bottomNavHeight).toBe(64);
    expect(radii.card).toBe(16);
    expect(radii.cardProminent).toBe(20);
    expect(radii.floatingNav).toBe(32);
  });
});
