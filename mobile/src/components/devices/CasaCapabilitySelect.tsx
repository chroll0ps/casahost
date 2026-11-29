/**
 * CASAHOST Owner Mobile — Shared Capability Select
 * 
 * Segmented options picker for Modes and Fan Speeds.
 * Strictly respects backend contracts:
 * - Modes: COOL, HEAT, AUTO, FAN (Zero "Dry")
 * - Fan Speeds: AUTO, LOW, MEDIUM, HIGH (Zero "Turbo")
 */

import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
} from 'react-native';
import {
  Sun,
  Snowflake,
  Wind,
  Sparkles,
  Gauge,
  RotateCw,
} from 'lucide-react-native';
import { colors } from '../../design-system/tokens/colors';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';
import { OptionItem } from '../../utils/device-capabilities';

export interface CasaCapabilitySelectProps {
  label?: string;
  selectedValue: string | null;
  options: OptionItem[];
  onSelect: (value: string) => void;
  disabled?: boolean;
  isUpdating?: boolean;
  variant?: 'compact' | 'segmented';
  style?: ViewStyle;
  testID?: string;
}

function getOptionIcon(value: string, color: string) {
  switch (value.toUpperCase()) {
    case 'COOL':
      return <Snowflake size={16} color={color} />;
    case 'HEAT':
      return <Sun size={16} color={color} />;
    case 'FAN':
      return <Wind size={16} color={color} />;
    case 'AUTO':
      return <Sparkles size={16} color={color} />;
    case 'LOW':
    case 'MEDIUM':
    case 'HIGH':
      return <Gauge size={16} color={color} />;
    default:
      return <RotateCw size={16} color={color} />;
  }
}

export const CasaCapabilitySelect: React.FC<CasaCapabilitySelectProps> = ({
  label,
  selectedValue,
  options,
  onSelect,
  disabled = false,
  isUpdating = false,
  variant = 'segmented',
  style,
  testID,
}) => {
  if (options.length === 0) return null;

  // Cycle to next option for compact inline row
  const handleCycleNext = () => {
    if (disabled) return;
    const currentIndex = options.findIndex((o) => o.value === selectedValue);
    const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % options.length;
    onSelect(options[nextIndex].value);
  };

  const currentOption = options.find((o) => o.value === selectedValue) || options[0];

  if (variant === 'compact') {
    return (
      <TouchableOpacity
        style={[styles.compactPill, disabled && styles.disabled, style]}
        onPress={handleCycleNext}
        disabled={disabled}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={`Change ${label || 'option'}. Current: ${currentOption.label}`}
        testID={testID}
      >
        {isUpdating ? (
          <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.7 }] }} />
        ) : (
          <>
            {getOptionIcon(currentOption.value, colors.primary)}
            <Text style={styles.compactText} numberOfLines={1}>
              {currentOption.label}
            </Text>
          </>
        )}
      </TouchableOpacity>
    );
  }

  // Segmented flagship row for Device Details
  return (
    <View style={[styles.container, style]} testID={testID}>
      {label && (
        <View style={styles.headerRow}>
          <Text style={styles.label}>{label}</Text>
          {isUpdating && (
            <View style={styles.updatingBadge}>
              <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.6 }] }} />
              <Text style={styles.updatingText}>Updating...</Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.segmentedTrack}>
        {options.map((opt) => {
          const isSelected = opt.value === selectedValue;
          const iconColor = isSelected ? '#FFFFFF' : '#717784';

          return (
            <TouchableOpacity
              key={opt.value}
              style={[
                styles.segmentTab,
                isSelected && styles.segmentTabSelected,
                disabled && styles.disabled,
              ]}
              onPress={() => onSelect(opt.value)}
              disabled={disabled}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={opt.label}
            >
              {getOptionIcon(opt.value, iconColor)}
              <Text style={[styles.segmentLabel, isSelected && styles.segmentLabelSelected]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontFamily: typography.fontFamily.semiBold,
    color: '#717784',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  updatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  updatingText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.medium,
    color: colors.primary,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: radii.lg,
    padding: 3,
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  segmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  segmentTabSelected: {
    backgroundColor: colors.primary,
  },
  segmentLabel: {
    fontSize: 13,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  segmentLabelSelected: {
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.6,
  },
  compactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.md,
    minHeight: 32,
  },
  compactText: {
    fontSize: 12,
    fontFamily: typography.fontFamily.semiBold,
    color: colors.primary,
  },
});
