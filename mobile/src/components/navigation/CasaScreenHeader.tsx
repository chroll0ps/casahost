import React, { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { shadows } from '../../design-system';

interface CasaScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  backAccessibilityLabel?: string;
  right?: ReactNode;
}

/**
 * The shared owner-mobile header used by the Rooms family of screens.
 * Keeping the safe-area inset and action geometry here prevents detail routes
 * from drifting into a separate visual treatment.
 */
export const CasaScreenHeader: React.FC<CasaScreenHeaderProps> = ({
  title,
  subtitle,
  onBack,
  backAccessibilityLabel = 'Go back',
  right,
}) => {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <CasaHeaderAction onPress={onBack} accessibilityLabel={backAccessibilityLabel}>
          <ArrowLeft size={20} color="#17191D" strokeWidth={2} />
        </CasaHeaderAction>

        <View style={styles.titleContainer}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>

        {right ?? <View style={styles.actionPlaceholder} />}
      </View>
    </View>
  );
};

export const CasaHeaderAction: React.FC<{
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  children: ReactNode;
}> = ({ onPress, disabled = false, accessibilityLabel, children }) => (
  <TouchableOpacity
    style={styles.circleButton}
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    activeOpacity={0.8}
  >
    {children}
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'transparent',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  circleButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.card,
  },
  titleContainer: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17191D',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 12,
    color: '#717784',
    textAlign: 'center',
    marginTop: 2,
    lineHeight: 16,
  },
  actionPlaceholder: {
    width: 44,
    height: 44,
  },
});
