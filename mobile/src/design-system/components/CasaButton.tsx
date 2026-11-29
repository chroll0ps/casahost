import React from 'react';
import {
  TouchableOpacity,
  Text,
  ActivityIndicator,
  StyleSheet,
  ViewStyle,
  TextStyle,
  View,
} from 'react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { sizing } from '../tokens/sizing';
import { spacing } from '../tokens/spacing';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'base' | 'lg';

export interface CasaButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  pill?: boolean;
  disabled?: boolean;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
  testID?: string;
}

/**
 * CasaButton
 * 
 * Primary actionable control for CASAHOST Owner Mobile. Calibrated with the brand
 * orange accent (#FF5A0A), luxury button heights, and full accessibility semantics.
 */
export const CasaButton: React.FC<CasaButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  size = 'base',
  pill = false,
  disabled = false,
  loading = false,
  leftIcon,
  rightIcon,
  style,
  textStyle,
  testID,
}) => {
  const isInteractive = !disabled && !loading;

  const getHeight = (): number => {
    switch (size) {
      case 'sm':
        return sizing.buttonSm;
      case 'lg':
        return sizing.buttonLg;
      case 'base':
      default:
        return sizing.buttonBase;
    }
  };

  const getContainerVariantStyle = (): ViewStyle => {
    switch (variant) {
      case 'secondary':
        return {
          backgroundColor: colors.primarySoft,
          borderWidth: 0,
        };
      case 'outline':
        return {
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
        };
      case 'ghost':
        return {
          backgroundColor: 'transparent',
          borderWidth: 0,
        };
      case 'danger':
        return {
          backgroundColor: colors.danger,
          borderWidth: 0,
        };
      case 'primary':
      default:
        return {
          backgroundColor: colors.primary,
          borderWidth: 0,
        };
    }
  };

  const getTextVariantStyle = (): TextStyle => {
    switch (variant) {
      case 'secondary':
        return { color: colors.primary };
      case 'outline':
        return { color: colors.textPrimary };
      case 'ghost':
        return { color: colors.textPrimary };
      case 'danger':
      case 'primary':
      default:
        return { color: colors.textInverse };
    }
  };

  const getSpinnerColor = (): string => {
    switch (variant) {
      case 'secondary':
      case 'outline':
      case 'ghost':
        return colors.primary;
      case 'danger':
      case 'primary':
      default:
        return colors.textInverse;
    }
  };

  return (
    <TouchableOpacity
      testID={testID}
      activeOpacity={0.75}
      onPress={isInteractive ? onPress : undefined}
      disabled={!isInteractive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !isInteractive, busy: loading }}
      style={[
        styles.baseContainer,
        getContainerVariantStyle(),
        {
          height: getHeight(),
          borderRadius: pill ? radii.buttonPill : radii.button,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={getSpinnerColor()} testID={`${testID ?? 'button'}-spinner`} />
      ) : (
        <View style={styles.contentRow}>
          {leftIcon ? <View style={styles.leftIconWrapper}>{leftIcon}</View> : null}
          <Text
            style={[
              typography.button,
              size === 'sm' && styles.textSm,
              getTextVariantStyle(),
              textStyle,
            ]}
          >
            {label}
          </Text>
          {rightIcon ? <View style={styles.rightIconWrapper}>{rightIcon}</View> : null}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  baseContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.base,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textSm: {
    fontSize: 13,
    lineHeight: 16,
  },
  leftIconWrapper: {
    marginRight: spacing.sm,
  },
  rightIconWrapper: {
    marginLeft: spacing.sm,
  },
});

