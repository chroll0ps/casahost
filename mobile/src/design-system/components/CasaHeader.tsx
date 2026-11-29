import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { ArrowLeft, X } from 'lucide-react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { spacing } from '../tokens/spacing';
import { sizing } from '../tokens/sizing';

export type HeaderVariant = 'root' | 'detail' | 'modal';

export interface CasaHeaderProps {
  title?: string;
  subtitle?: string;
  variant?: HeaderVariant;
  onBack?: () => void;
  onClose?: () => void;
  rightAction?: React.ReactNode;
  leftAction?: React.ReactNode;
  centerComponent?: React.ReactNode;
  style?: ViewStyle;
}

/**
 * CasaHeader
 * 
 * Configurable screen header supporting root tabs, sub-screen navigation with back button,
 * or modal presentation with dismiss button.
 */
export const CasaHeader: React.FC<CasaHeaderProps> = ({
  title,
  subtitle,
  variant = 'root',
  onBack,
  onClose,
  rightAction,
  leftAction,
  centerComponent,
  style,
}) => {
  return (
    <View style={[styles.container, style]}>
      {/* Left Slot */}
      <View style={styles.leftSlot}>
        {leftAction ? (
          leftAction
        ) : variant === 'detail' && onBack ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={onBack}
            style={styles.actionButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <ArrowLeft size={sizing.iconBase} color={colors.textPrimary} strokeWidth={2} />
          </TouchableOpacity>
        ) : variant === 'modal' && onClose ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Close dialog"
            onPress={onClose}
            style={styles.actionButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <X size={sizing.iconBase} color={colors.textPrimary} strokeWidth={2} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Center Slot */}
      <View style={styles.centerSlot}>
        {centerComponent ? (
          centerComponent
        ) : (
          <View style={variant === 'root' ? styles.alignLeft : styles.alignCenter}>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            {title ? (
              <Text
                style={variant === 'root' ? styles.rootTitle : styles.detailTitle}
                numberOfLines={1}
              >
                {title}
              </Text>
            ) : null}
          </View>
        )}
      </View>

      {/* Right Slot */}
      <View style={styles.rightSlot}>{rightAction ?? null}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: sizing.headerHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.screenHorizontal,
    backgroundColor: colors.background,
  },
  leftSlot: {
    minWidth: spacing.touchTargetMin,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  centerSlot: {
    flex: 1,
    marginHorizontal: spacing.sm,
    justifyContent: 'center',
  },
  rightSlot: {
    minWidth: spacing.touchTargetMin,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  actionButton: {
    width: spacing.touchTargetMin,
    height: spacing.touchTargetMin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alignLeft: {
    alignItems: 'flex-start',
  },
  alignCenter: {
    alignItems: 'center',
  },
  rootTitle: {
    ...typography.screenHeading,
    color: colors.textPrimary,
  },
  detailTitle: {
    ...typography.cardHeading,
    color: colors.textPrimary,
  },
  subtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
});
