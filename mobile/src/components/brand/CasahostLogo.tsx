import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';

interface CasahostLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
}

/**
 * CASAHOST Brand Logo
 * 
 * PROVENANCE (M2-R2 Item 8):
 * Adapted directly from the approved code-native vector logo in:
 * `frontend-v2/src/components/ui/CasahostLogo.tsx`
 * 
 * Renders the official Casahost house-with-beacon emblem inside the brand orange container.
 * Zero screenshot crops. Zero generic Lucide Home placeholder.
 */
export const CasahostBrandLogo: React.FC<CasahostLogoProps> = ({
  size = 'md',
  showSubtitle = true,
}) => {
  const iconSize = size === 'sm' ? 20 : size === 'lg' ? 36 : 28;
  const boxSize = size === 'sm' ? 38 : size === 'lg' ? 68 : 52;
  const titleSize = size === 'sm' ? 15 : size === 'lg' ? 24 : 18;

  return (
    <View style={styles.container}>
      <View style={[styles.iconBox, { width: boxSize, height: boxSize, borderRadius: boxSize / 3.8 }]}>
        <Svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 24 24"
          fill="none"
        >
          <Path
            d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5z"
            stroke="#FFFFFF"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M9 21V12h6v9"
            stroke="#FFFFFF"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={12} cy={7.5} r={1.5} fill="#FFFFFF" />
        </Svg>
      </View>
      <View style={styles.textContainer}>
        <Text style={[styles.wordmark, { fontSize: titleSize }]}>CASAHOST</Text>
        {showSubtitle && <Text style={styles.subtitle}>SMART LIVING</Text>}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconBox: {
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF5A0A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  textContainer: {
    alignItems: 'center',
  },
  wordmark: {
    fontWeight: '800',
    color: '#17191D',
    letterSpacing: 2,
  },
  subtitle: {
    fontSize: 10,
    fontWeight: '600',
    color: '#717784',
    letterSpacing: 1.5,
    marginTop: 2,
  },
});
