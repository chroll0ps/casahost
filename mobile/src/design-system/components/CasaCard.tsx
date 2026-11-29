import React from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  ViewStyle,
  StyleProp,
} from 'react-native';
import { colors } from '../tokens/colors';
import { spacing } from '../tokens/spacing';
import { radii } from '../tokens/radii';
import { shadows } from '../tokens/shadows';

export type CardPadding = 'none' | 'compact' | 'base' | 'relaxed';
export type CardElevation = 'none' | 'subtle' | 'card';

export interface CasaCardProps {
  children: React.ReactNode;
  padding?: CardPadding;
  elevation?: CardElevation;
  bordered?: boolean;
  prominent?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityRole?: 'button' | 'none';
  accessibilityLabel?: string;
}

/**
 * CasaCard
 * 
 * Foundational container card representing physical property cards, room summaries,
 * device controllers, and detail groups across V3 screens.
 */
export const CasaCard: React.FC<CasaCardProps> = ({
  children,
  padding = 'base',
  elevation = 'card',
  bordered = true,
  prominent = false,
  onPress,
  style,
  testID,
  accessibilityRole,
  accessibilityLabel,
}) => {
  const getPaddingStyle = (): ViewStyle => {
    switch (padding) {
      case 'none':
        return { padding: 0 };
      case 'compact':
        return { padding: spacing.cardPaddingCompact };
      case 'relaxed':
        return { padding: spacing.cardPaddingRelaxed };
      case 'base':
      default:
        return { padding: spacing.cardPaddingBase };
    }
  };

  const getElevationStyle = (): ViewStyle => {
    switch (elevation) {
      case 'none':
        return shadows.none;
      case 'subtle':
        return shadows.subtle;
      case 'card':
      default:
        return shadows.card;
    }
  };

  const cardStyles = [
    styles.card,
    getPaddingStyle(),
    getElevationStyle(),
    bordered && styles.bordered,
    prominent && styles.prominentRadius,
    style,
  ];

  if (onPress) {
    return (
      <TouchableOpacity
        testID={testID}
        activeOpacity={0.7}
        onPress={onPress}
        accessibilityRole={accessibilityRole ?? 'button'}
        accessibilityLabel={accessibilityLabel}
        style={cardStyles}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return (
    <View testID={testID} style={cardStyles}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    marginBottom: spacing.itemGap,
  },
  bordered: {
    borderWidth: 1,
    borderColor: colors.border,
  },
  prominentRadius: {
    borderRadius: radii.cardProminent,
  },
});

