import React, { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export type CasaHeroGradientVariant = 'activity' | 'rooms';

interface CasaHeroGradientProps {
  variant?: CasaHeroGradientVariant;
  testID?: string;
}

/** The shared full-frame hero treatment. Rooms uses a softer warm wash so the
 * architectural cutaway and its rounded frame read as one continuous surface. */
export function CasaHeroGradient({ variant = 'activity', testID }: CasaHeroGradientProps) {
  const id = `casaHero${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const stops = variant === 'rooms'
    ? [
      { offset: '0', color: '#FFF9F3', opacity: 0.98 },
      { offset: '0.54', color: '#FFF6EE', opacity: 0.82 },
      { offset: '1', color: '#F2DDC9', opacity: 0.12 },
    ]
    : [
      { offset: '0', color: '#D63F08', opacity: 0.97 },
      { offset: '0.6', color: '#C84E17', opacity: 0.45 },
      { offset: '1', color: '#32190B', opacity: 0.08 },
    ];

  return (
    <Svg testID={testID} style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none" accessible={false}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          {stops.map((stop) => (
            <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} stopOpacity={stop.opacity} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
