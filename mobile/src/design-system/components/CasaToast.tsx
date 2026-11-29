import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
} from 'lucide-react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { spacing } from '../tokens/spacing';
import { sizing } from '../tokens/sizing';
import { shadows } from '../tokens/shadows';

export type ToastVariant = 'success' | 'warning' | 'error' | 'info';

export interface CasaToastProps {
  message: string;
  variant?: ToastVariant;
  title?: string;
  style?: ViewStyle;
  /** Compact dark surface used by floating security feedback. */
  dark?: boolean;
}

/**
 * CasaToast
 * 
 * Non-blocking notification surface displaying transient feedback.
 */
export const CasaToast: React.FC<CasaToastProps> = ({
  message,
  variant = 'info',
  title,
  style,
  dark = false,
}) => {
  const getVariantConfig = () => {
    const iconColor = dark ? '#FFFFFF' : undefined;
    switch (variant) {
      case 'success':
        return {
          icon: <CheckCircle2 size={sizing.iconSm} color={iconColor ?? colors.success} strokeWidth={2} />,
          borderColor: colors.success,
          bg: colors.successSoft,
        };
      case 'warning':
        return {
          icon: <AlertTriangle size={sizing.iconSm} color={iconColor ?? colors.warning} strokeWidth={2} />,
          borderColor: colors.warning,
          bg: colors.warningSoft,
        };
      case 'error':
        return {
          icon: <XCircle size={sizing.iconSm} color={iconColor ?? colors.danger} strokeWidth={2} />,
          borderColor: colors.danger,
          bg: colors.dangerSoft,
        };
      case 'info':
      default:
        return {
          icon: <Info size={sizing.iconSm} color={iconColor ?? colors.info} strokeWidth={2} />,
          borderColor: colors.info,
          bg: colors.infoSoft,
        };
    }
  };

  const config = getVariantConfig();

  return (
    <View style={[styles.container, dark && styles.darkContainer, { borderLeftColor: config.borderColor }, style]}>
      <View style={styles.iconContainer}>{config.icon}</View>
      <View style={styles.textContainer}>
        {title ? <Text style={[styles.title, dark && styles.darkText]}>{title}</Text> : null}
        <Text style={[styles.message, dark && styles.darkMessage]}>{message}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    ...shadows.card,
  },
  darkContainer: {
    backgroundColor: '#202329',
    borderColor: 'rgba(255,255,255,0.12)',
    borderLeftWidth: 0,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  iconContainer: {
    marginRight: spacing.md,
  },
  textContainer: {
    flexShrink: 1,
    flexGrow: 0,
    maxWidth: '100%',
  },
  title: {
    ...typography.cardHeading,
    fontSize: 14,
    lineHeight: 18,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  message: {
    ...typography.secondary,
    color: colors.textSecondary,
  },
  darkText: { color: '#FFFFFF' },
  darkMessage: { color: '#D7DCE5' },
});
