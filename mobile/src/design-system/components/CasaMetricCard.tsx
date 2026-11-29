import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { CasaCard } from './CasaCard';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { spacing } from '../tokens/spacing';

export interface CasaMetricCardProps {
  label: string;
  value: string;
  unit?: string;
  trend?: string;
  trendPositive?: boolean;
  icon?: React.ReactNode;
  subtitle?: string;
  onPress?: () => void;
  style?: ViewStyle;
}

/**
 * CasaMetricCard
 * 
 * High-density KPI card for properties, room environments, and energy readouts.
 */
export const CasaMetricCard: React.FC<CasaMetricCardProps> = ({
  label,
  value,
  unit,
  trend,
  trendPositive,
  icon,
  subtitle,
  onPress,
  style,
}) => {
  return (
    <CasaCard padding="compact" onPress={onPress} style={style}>
      <View style={styles.headerRow}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        {icon ? <View style={styles.iconContainer}>{icon}</View> : null}
      </View>

      <View style={styles.valueRow}>
        <Text style={styles.value}>{value}</Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>

      {trend || subtitle ? (
        <View style={styles.footerRow}>
          {trend ? (
            <Text
              style={[
                styles.trendText,
                { color: trendPositive ? colors.successText : colors.dangerText },
              ]}
            >
              {trend}
            </Text>
          ) : null}
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}
    </CasaCard>
  );
};

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  label: {
    ...typography.secondary,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  iconContainer: {
    marginLeft: spacing.sm,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginVertical: 2,
  },
  value: {
    ...typography.metric,
    color: colors.textPrimary,
  },
  unit: {
    ...typography.cardHeading,
    color: colors.textSecondary,
    marginLeft: spacing.xs,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  trendText: {
    ...typography.caption,
    fontWeight: '600',
    marginRight: spacing.sm,
  },
  subtitle: {
    ...typography.caption,
    color: colors.textMuted,
  },
});

