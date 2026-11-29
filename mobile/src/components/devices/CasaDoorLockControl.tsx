/**
 * CASAHOST Owner Mobile — Shared Door Lock Control
 * 
 * Strict V10 contract adherence:
 * - LOCK and UNLOCK capabilities
 * - Clear physical security state indicators (Locked vs Unlocked vs Unknown)
 * - Zero fabricated states: null/undefined is explicitly Unknown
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
import { Lock, Unlock, ShieldCheck, ShieldAlert, HelpCircle } from 'lucide-react-native';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

export interface CasaDoorLockControlProps {
  isLocked?: boolean | null;
  onLock: () => void;
  onUnlock: () => void;
  disabled?: boolean;
  isUpdating?: boolean;
  variant?: 'compact' | 'hero';
  style?: ViewStyle;
  testID?: string;
}

export const CasaDoorLockControl: React.FC<CasaDoorLockControlProps> = ({
  isLocked,
  onLock,
  onUnlock,
  disabled = false,
  isUpdating = false,
  variant = 'compact',
  style,
  testID,
}) => {
  const isUnknown = isLocked === null || isLocked === undefined;

  if (variant === 'hero') {
    return (
      <View style={[styles.heroCard, style]} testID={testID}>
        <View style={styles.heroStateRow}>
          <View
            style={[
              styles.stateIconCircle,
              isUnknown
                ? styles.stateIconUnknown
                : isLocked
                ? styles.stateIconLocked
                : styles.stateIconUnlocked,
            ]}
          >
            {isUnknown ? (
              <HelpCircle size={32} color="#717784" />
            ) : isLocked ? (
              <Lock size={32} color="#20B15A" />
            ) : (
              <Unlock size={32} color="#EF4444" />
            )}
          </View>

          <View style={styles.stateDetails}>
            <Text style={styles.stateTitle}>
              {isUnknown
                ? 'Lock status unavailable'
                : isLocked
                ? 'Door is Locked'
                : 'Door is Unlocked'}
            </Text>
            <View style={styles.statusBadgeRow}>
              {isUnknown ? (
                <Text style={styles.statusBadgeNeutral}>Status Unknown</Text>
              ) : isLocked ? (
                <>
                  <ShieldCheck size={14} color="#20B15A" />
                  <Text style={styles.statusBadgeSuccess}>Locked</Text>
                </>
              ) : (
                <>
                  <ShieldAlert size={14} color="#EF4444" />
                  <Text style={styles.statusBadgeWarning}>Unlocked</Text>
                </>
              )}
            </View>
          </View>
        </View>

        {isUnknown ? (
          <View style={styles.heroDualActionsRow}>
            <TouchableOpacity
              style={[styles.heroDualButton, styles.heroLockButton, disabled && styles.disabled]}
              onPress={onLock}
              disabled={disabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Lock door"
            >
              {isUpdating ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Lock size={18} color="#FFFFFF" />
                  <Text style={styles.heroActionButtonText}>Lock</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.heroDualButton, styles.heroUnlockButton, disabled && styles.disabled]}
              onPress={onUnlock}
              disabled={disabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Unlock door"
            >
              {isUpdating ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Unlock size={18} color="#FFFFFF" />
                  <Text style={styles.heroActionButtonText}>Unlock</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={[
              styles.heroActionButton,
              isLocked ? styles.heroUnlockButton : styles.heroLockButton,
              disabled && styles.disabled,
            ]}
            onPress={isLocked ? onUnlock : onLock}
            disabled={disabled}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={isLocked ? 'Unlock door' : 'Lock door'}
          >
            {isUpdating ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                {isLocked ? <Unlock size={18} color="#FFFFFF" /> : <Lock size={18} color="#FFFFFF" />}
                <Text style={styles.heroActionButtonText}>
                  {isLocked ? 'Tap to Unlock' : 'Tap to Lock'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  }

  // Compact inline variant (For All Devices / Room Details row)
  if (isUnknown) {
    return (
      <View style={[styles.compactContainerUnknown, style]} testID={testID}>
        <TouchableOpacity
          style={[styles.compactSmallAction, disabled && styles.disabled]}
          onPress={onLock}
          disabled={disabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Lock door"
        >
          {isUpdating ? (
            <ActivityIndicator size="small" color="#17191D" />
          ) : (
            <>
              <Lock size={12} color="#17191D" />
              <Text style={styles.compactSmallActionText}>Lock</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.compactSmallAction, disabled && styles.disabled]}
          onPress={onUnlock}
          disabled={disabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Unlock door"
        >
          {isUpdating ? (
            <ActivityIndicator size="small" color="#17191D" />
          ) : (
            <>
              <Unlock size={12} color="#17191D" />
              <Text style={styles.compactSmallActionText}>Unlock</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={[
        styles.compactButton,
        isLocked ? styles.compactButtonLocked : styles.compactButtonUnlocked,
        disabled && styles.disabled,
        style,
      ]}
      onPress={isLocked ? onUnlock : onLock}
      disabled={disabled}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={isLocked ? 'Unlock' : 'Lock'}
      testID={testID}
    >
      {isUpdating ? (
        <ActivityIndicator
          size="small"
          color={isLocked ? '#20B15A' : '#EF4444'}
          style={{ transform: [{ scale: 0.7 }] }}
        />
      ) : (
        <>
          {isLocked ? <Lock size={13} color="#20B15A" /> : <Unlock size={13} color="#EF4444" />}
          <Text style={[styles.compactButtonText, isLocked ? styles.textLocked : styles.textUnlocked]}>
            {isLocked ? 'Locked' : 'Unlocked'}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  compactButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.md,
    borderWidth: 1,
    minHeight: 30,
  },
  compactButtonLocked: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  compactButtonUnlocked: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  compactContainerUnknown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8F9FA',
    padding: 3,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  compactSmallAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: radii.sm,
  },
  compactSmallActionText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.semiBold,
    color: '#17191D',
  },
  compactButtonText: {
    fontSize: 11,
    fontFamily: typography.fontFamily.semiBold,
  },
  textLocked: {
    color: '#15803D',
  },
  textUnlocked: {
    color: '#DC2626',
  },
  disabled: {
    opacity: 0.6,
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 16,
  },
  heroStateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 20,
  },
  stateIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stateIconLocked: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  stateIconUnlocked: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  stateIconUnknown: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  stateDetails: {
    flex: 1,
    gap: 4,
  },
  stateTitle: {
    fontSize: 18,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusBadgeSuccess: {
    fontSize: 13,
    fontFamily: typography.fontFamily.medium,
    color: '#15803D',
  },
  statusBadgeWarning: {
    fontSize: 13,
    fontFamily: typography.fontFamily.medium,
    color: '#DC2626',
  },
  statusBadgeNeutral: {
    fontSize: 13,
    fontFamily: typography.fontFamily.medium,
    color: '#717784',
  },
  heroActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radii.lg,
  },
  heroDualActionsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  heroDualButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radii.lg,
  },
  heroLockButton: {
    backgroundColor: '#20B15A',
  },
  heroUnlockButton: {
    backgroundColor: '#17191D',
  },
  heroActionButtonText: {
    fontSize: 15,
    fontFamily: typography.fontFamily.semiBold,
    color: '#FFFFFF',
  },
});
