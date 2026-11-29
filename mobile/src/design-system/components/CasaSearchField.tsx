import React from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { Search, X } from 'lucide-react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { sizing } from '../tokens/sizing';
import { spacing } from '../tokens/spacing';

export interface CasaSearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  size?: 'sm' | 'base';
  style?: ViewStyle;
  testID?: string;
}

/**
 * CasaSearchField
 * 
 * Clean search input with search icon, clear action, and soft borders.
 */
export const CasaSearchField: React.FC<CasaSearchFieldProps> = ({
  value,
  onChangeText,
  placeholder = 'Search...',
  onClear,
  size = 'base',
  style,
  testID,
}) => {
  const height = size === 'sm' ? sizing.inputSm : sizing.inputBase;

  const handleClear = () => {
    onChangeText('');
    onClear?.();
  };

  return (
    <View style={[styles.container, { height }, style]}>
      <Search
        size={sizing.iconSm}
        color={colors.textSecondary}
        strokeWidth={2}
        style={styles.searchIcon}
      />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        style={[styles.input, typography.body]}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={placeholder}
      />
      {value.length > 0 ? (
        <TouchableOpacity
          onPress={handleClear}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.clearButton}
        >
          <X size={sizing.iconXs} color={colors.textSecondary} strokeWidth={2} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
  },
  searchIcon: {
    marginRight: spacing.sm,
  },
  input: {
    flex: 1,
    color: colors.textPrimary,
    paddingVertical: 0,
  },
  clearButton: {
    padding: spacing.xs,
  },
});

