import React from 'react';
import {
  TouchableOpacity,
  Text,
  View,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { sizing } from '../tokens/sizing';
import { spacing } from '../tokens/spacing';

export interface CasaFilterChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  count?: number;
  size?: 'sm' | 'base';
  style?: ViewStyle;
}

/**
 * CasaFilterChip
 * 
 * Selectable filter pill for segmented views (e.g. Guest access statuses, device categories).
 */
export const CasaFilterChip: React.FC<CasaFilterChipProps> = ({
  label,
  selected,
  onPress,
  count,
  size = 'base',
  style,
}) => {
  const height = size === 'sm' ? sizing.chipSm : sizing.chipBase;

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${label}${count !== undefined ? `, ${count} items` : ''}`}
      style={[
        styles.chip,
        { height },
        selected ? styles.chipSelected : styles.chipUnselected,
        style,
      ]}
    >
      <Text
        style={[
          typography.chip,
          selected ? styles.textSelected : styles.textUnselected,
        ]}
      >
        {label}
      </Text>
      {count !== undefined ? (
        <View
          style={[
            styles.countBadge,
            selected ? styles.countBadgeSelected : styles.countBadgeUnselected,
          ]}
        >
          <Text
            style={[
              styles.countText,
              selected ? styles.countTextSelected : styles.countTextUnselected,
            ]}
          >
            {count}
          </Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.chip,
    marginRight: spacing.sm,
    alignSelf: 'flex-start',
  },
  chipSelected: {
    backgroundColor: colors.textPrimary,
    borderWidth: 0,
  },
  chipUnselected: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  textSelected: {
    color: colors.textInverse,
  },
  textUnselected: {
    color: colors.textSecondary,
  },
  countBadge: {
    marginLeft: spacing.xs + 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.pill,
  },
  countBadgeSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  countBadgeUnselected: {
    backgroundColor: colors.surfaceSubtle,
  },
  countText: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '700',
  },
  countTextSelected: {
    color: colors.textInverse,
  },
  countTextUnselected: {
    color: colors.textSecondary,
  },
});

