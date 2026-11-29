import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { sizing } from '../tokens/sizing';
import { spacing } from '../tokens/spacing';

export type StatusVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface CasaStatusChipProps {
  label: string;
  variant?: StatusVariant;
  showDot?: boolean;
  size?: 'sm' | 'base';
  style?: ViewStyle;
}

/**
 * CasaStatusChip
 * 
 * Semantic status indicator badge (e.g. "Active", "Online", "Expiring Soon", "Offline").
 */
export const CasaStatusChip: React.FC<CasaStatusChipProps> = ({
  label,
  variant = 'neutral',
  showDot = true,
  size = 'base',
  style,
}) => {
  const getTheme = () => {
    switch (variant) {
      case 'success':
        return {
          bg: colors.successSoft,
          text: colors.successText,
          dot: colors.success,
        };
      case 'warning':
        return {
          bg: colors.warningSoft,
          text: colors.warningText,
          dot: colors.warning,
        };
      case 'danger':
        return {
          bg: colors.dangerSoft,
          text: colors.dangerText,
          dot: colors.danger,
        };
      case 'info':
        return {
          bg: colors.infoSoft,
          text: colors.infoText,
          dot: colors.info,
        };
      case 'neutral':
      default:
        return {
          bg: colors.surfaceSubtle,
          text: colors.textSecondary,
          dot: colors.textMuted,
        };
    }
  };

  const theme = getTheme();
  const height = size === 'sm' ? sizing.chipSm : sizing.chipBase;

  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: theme.bg,
          height,
        },
        style,
      ]}
    >
      {showDot ? (
        <View style={[styles.dot, { backgroundColor: theme.dot }]} />
      ) : null}
      <Text
        style={[
          typography.chip,
          { color: theme.text },
          size === 'sm' && styles.textSm,
        ]}
      >
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.chip,
    alignSelf: 'flex-start',
  },
  dot: {
    width: sizing.statusDot,
    height: sizing.statusDot,
    borderRadius: radii.pill,
    marginRight: spacing.xs + 2,
  },
  textSm: {
    fontSize: 11,
    lineHeight: 14,
  },
});

