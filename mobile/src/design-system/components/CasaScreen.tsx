import React from 'react';
import {
  View,
  StyleSheet,
  ViewStyle,
  ScrollView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../tokens/colors';
import { spacing } from '../tokens/spacing';

export type FloatingNavigationMode = 'visible' | 'hidden' | 'none';

export interface CasaScreenProps {
  children: React.ReactNode;
  scrollable?: boolean;
  style?: ViewStyle;
  contentContainerStyle?: ViewStyle;
  backgroundColor?: string;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  floatingNavigation?: FloatingNavigationMode; // 'visible' adds 100px nav clearance; 'hidden' adds safe-area padding; 'none' is flush
  bottomClearance?: boolean; // Legacy/convenience alias for floatingNavigation === 'visible'
  keyboardAvoiding?: boolean;
}

/**
 * CasaScreen
 * 
 * Standard base screen container providing safe-area insets, keyboard avoidance,
 * consistent luxury canvas background, and configurable floating navigation clearance.
 */
export const CasaScreen: React.FC<CasaScreenProps> = ({
  children,
  scrollable = false,
  style,
  contentContainerStyle,
  backgroundColor = colors.background,
  edges = ['top', 'left', 'right'],
  floatingNavigation,
  bottomClearance,
  keyboardAvoiding = true,
}) => {
  const insets = useSafeAreaInsets();

  // Determine navigation mode: explicit floatingNavigation prop takes precedence
  const effectiveNavMode: FloatingNavigationMode = 
    floatingNavigation ?? (bottomClearance === true ? 'visible' : bottomClearance === false ? 'hidden' : 'none');

  const containerStyle: ViewStyle = {
    flex: 1,
    backgroundColor,
    paddingTop: edges.includes('top') ? insets.top : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
    paddingLeft: edges.includes('left') ? insets.left : 0,
    paddingRight: edges.includes('right') ? insets.right : 0,
  };

  const bottomPadding =
    effectiveNavMode === 'visible'
      ? spacing.floatingNavClearance + (edges.includes('bottom') ? 0 : insets.bottom)
      : effectiveNavMode === 'hidden'
      ? spacing.base + (edges.includes('bottom') ? 0 : insets.bottom)
      : 0;

  const content = scrollable ? (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: bottomPadding },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.fixedContent, { paddingBottom: bottomPadding }, contentContainerStyle]}>
      {children}
    </View>
  );

  return (
    <View style={[containerStyle, style]}>
      <StatusBar barStyle="dark-content" backgroundColor={backgroundColor} />
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.screenHorizontal,
  },
  fixedContent: {
    flex: 1,
    paddingHorizontal: spacing.screenHorizontal,
  },
});


