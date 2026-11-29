import React from 'react';
import {
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { colors } from '../tokens/colors';
import { radii } from '../tokens/radii';
import { sizing } from '../tokens/sizing';

export type IconButtonVariant = 'ghost' | 'outline' | 'filled' | 'brand';

export interface CasaIconButtonProps {
  icon: React.ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  variant?: IconButtonVariant;
  size?: number; // default 44px for accessibility
  round?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  testID?: string;
}

/**
 * CasaIconButton
 * 
 * Accessible icon button with guaranteed minimum 44px touch target.
 */
export const CasaIconButton: React.FC<CasaIconButtonProps> = ({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'ghost',
  size = sizing.avatarBase, // 44px
  round = true,
  disabled = false,
  style,
  testID,
}) => {
  const getVariantStyle = (): ViewStyle => {
    switch (variant) {
      case 'filled':
        return {
          backgroundColor: colors.surfaceSubtle,
          borderWidth: 0,
        };
      case 'outline':
        return {
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
        };
      case 'brand':
        return {
          backgroundColor: colors.primary,
          borderWidth: 0,
        };
      case 'ghost':
      default:
        return {
          backgroundColor: 'transparent',
          borderWidth: 0,
        };
    }
  };

  return (
    <TouchableOpacity
      testID={testID}
      activeOpacity={0.7}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={[
        styles.container,
        getVariantStyle(),
        {
          width: size,
          height: size,
          borderRadius: round ? radii.pill : radii.button,
          opacity: disabled ? 0.4 : 1,
        },
        style,
      ]}
    >
      {icon}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

