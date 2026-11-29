/**
 * CASAHOST Owner Mobile — Shared Curtain Control
 * 
 * Strict V10 contract adherence:
 * - OPEN and CLOSE capabilities
 * - SET_POSITION (0 - 100%)
 * - ZERO STOP button (no STOP capability exists in backend)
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
import { ArrowUp, ArrowDown } from 'lucide-react-native';
import { colors } from '../../design-system/tokens/colors';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

export interface CasaCurtainControlProps {
  currentPosition?: number | null;
  isOpen?: boolean | null;
  onOpen: () => void;
  onClose: () => void;
  onSetPosition?: (position: number) => void;
  disabled?: boolean;
  isUpdating?: boolean;
  variant?: 'compact' | 'hero';
  style?: ViewStyle;
  testID?: string;
}

export const CasaCurtainControl: React.FC<CasaCurtainControlProps> = ({
  currentPosition,
  isOpen,
  onOpen,
  onClose,
  onSetPosition,
  disabled = false,
  isUpdating = false,
  variant = 'compact',
  style,
  testID,
}) => {
  if (variant === 'hero') {
    return (
      <View style={[styles.heroCard, style]} testID={testID}>
        <View style={styles.heroTopRow}>
          <View style={styles.heroStatusInfo}>
            <Text style={styles.heroStatusTitle}>
              {isOpen === true
                ? 'Curtains Open'
                : isOpen === false
                ? 'Curtains Closed'
                : 'Curtains'}
            </Text>
            <Text style={styles.heroPositionText}>
              Position: {currentPosition != null ? `${currentPosition}%` : '—'}
            </Text>
          </View>

          {isUpdating && (
            <View style={styles.updatingBadge}>
              <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.6 }] }} />
              <Text style={styles.updatingText}>Updating...</Text>
            </View>
          )}
        </View>

        {/* Primary Action Buttons (Open & Close ONLY - ZERO STOP) */}
        <View style={styles.heroButtonsRow}>
          <TouchableOpacity
            style={[styles.actionButton, styles.openButton, disabled && styles.buttonDisabled]}
            onPress={onOpen}
            disabled={disabled}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open curtain"
          >
            <ArrowUp size={18} color="#FFFFFF" />
            <Text style={styles.actionButtonTextWhite}>Open</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.closeButton, disabled && styles.buttonDisabled]}
            onPress={onClose}
            disabled={disabled}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Close curtain"
          >
            <ArrowDown size={18} color="#17191D" />
            <Text style={styles.actionButtonTextDark}>Close</Text>
          </TouchableOpacity>
        </View>

        {/* Position presets if onSetPosition supported */}
        {onSetPosition && (
          <View style={styles.positionPresetsContainer}>
            <Text style={styles.presetHeading}>Quick Position</Text>
            <View style={styles.presetsRow}>
              {[0, 25, 50, 75, 100].map((pct) => {
                const isSelected = currentPosition === pct;
                return (
                  <TouchableOpacity
                    key={pct}
                    style={[styles.presetChip, isSelected && styles.presetChipSelected]}
                    onPress={() => onSetPosition(pct)}
                    disabled={disabled}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.presetChipText, isSelected && styles.presetChipTextSelected]}>
                      {pct === 0 ? 'Closed' : pct === 100 ? 'Open' : `${pct}%`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}
      </View>
    );
  }

  // Compact inline variant (For All Devices row)
  return (
    <View style={[styles.compactRow, style]} testID={testID}>
      <TouchableOpacity
        style={[styles.compactBtn, disabled && styles.buttonDisabled]}
        onPress={onOpen}
        disabled={disabled}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Open"
      >
        <ArrowUp size={12} color={colors.primary} />
        <Text style={styles.compactBtnText}>Open</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.compactBtn, disabled && styles.buttonDisabled]}
        onPress={onClose}
        disabled={disabled}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Close"
      >
        <ArrowDown size={12} color="#717784" />
        <Text style={[styles.compactBtnText, { color: '#717784' }]}>Close</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  compactRow: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  compactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radii.sm,
    minHeight: 30,
  },
  compactBtnText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.semiBold,
    color: colors.primary,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 16,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  heroStatusInfo: {
    gap: 2,
  },
  heroStatusTitle: {
    fontSize: 16,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  heroPositionText: {
    fontSize: 13,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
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
  heroButtonsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radii.lg,
  },
  openButton: {
    backgroundColor: colors.primary,
  },
  closeButton: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  actionButtonTextWhite: {
    fontSize: 14,
    fontFamily: typography.fontFamily.semiBold,
    color: '#FFFFFF',
  },
  actionButtonTextDark: {
    fontSize: 14,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  positionPresetsContainer: {
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    paddingTop: 12,
  },
  presetHeading: {
    fontSize: 12,
    fontFamily: typography.fontFamily.semiBold,
    color: '#717784',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  presetsRow: {
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'space-between',
  },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: radii.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  presetChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetChipText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  presetChipTextSelected: {
    color: '#FFFFFF',
  },
});
