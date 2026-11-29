import React, { ReactNode } from 'react';
import {
  Image,
  ImageResizeMode,
  ImageSourcePropType,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { CasaHeroGradient } from '../ui/CasaHeroGradient';

/**
 * Shared detail hero frame used by Room Details and Device Details.
 * The frame owns geometry, clipping, media layering, and the gradient so
 * device-specific content cannot drift from the accepted room composition.
 */
export interface CasaDetailHeroProps {
  media: ReactNode;
  top?: ReactNode;
  middle?: ReactNode;
  bottom?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  mediaTestID?: string;
}

export interface CasaDetailHeroMediaProps {
  source: ImageSourcePropType;
  scale?: number;
  fit?: ImageResizeMode;
  testID?: string;
  primaryTestID?: string;
  onError?: () => void;
}

/**
 * Shared photographic treatment for detail heroes. A soft, full-frame cover
 * layer keeps the rounded frame visually filled while the primary image keeps
 * its aspect ratio and can be gently scaled below 1 to reveal more of the
 * source photograph.
 */
export const CasaDetailHeroMedia: React.FC<CasaDetailHeroMediaProps> = ({
  source,
  scale = 0.82,
  fit = 'contain',
  testID = 'casa-detail-hero-background',
  primaryTestID = 'casa-detail-hero-primary-media',
  onError,
}) => (
  <View style={styles.mediaStack} pointerEvents="none">
    <Image
      source={source}
      style={[styles.mediaFill, styles.mediaBackdrop]}
      resizeMode="cover"
      blurRadius={8}
      onError={onError}
      testID={testID}
    />
    <Image
      source={source}
      style={[styles.mediaFill, { transform: [{ scale: Math.min(1, Math.max(0.5, scale)) }] }]}
      resizeMode={fit}
      onError={onError}
      testID={primaryTestID}
    />
  </View>
);

export const CasaDetailHero: React.FC<CasaDetailHeroProps> = ({
  media,
  top,
  middle,
  bottom,
  style,
  testID = 'casa-detail-hero',
  mediaTestID = 'casa-detail-hero-media',
}) => (
  <View style={[styles.frame, style]} testID={testID}>
    <View style={styles.mediaLayer} testID={mediaTestID} pointerEvents="none">
      {media}
    </View>
    <CasaHeroGradient />

    <View style={styles.contentLayer} pointerEvents="box-none">
      {top ? <View style={styles.topSlot}>{top}</View> : <View />}
      {middle ? <View style={styles.middleSlot}>{middle}</View> : <View style={styles.middleSpacer} />}
    </View>

    {bottom ? <View style={styles.bottomSlot}>{bottom}</View> : null}
  </View>
);

const styles = StyleSheet.create({
  frame: {
    height: 210,
    width: '100%',
    backgroundColor: '#32190B',
    borderRadius: 19,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 24,
    alignItems: 'center',
  },
  mediaLayer: {
    ...StyleSheet.absoluteFill,
  },
  mediaStack: {
    ...StyleSheet.absoluteFill,
  },
  mediaFill: {
    ...StyleSheet.absoluteFill,
  },
  mediaBackdrop: {
    opacity: 0.38,
  },
  contentLayer: {
    flex: 1,
    width: '100%',
    padding: 15,
    justifyContent: 'space-between',
    zIndex: 2,
  },
  topSlot: {
    width: '100%',
  },
  middleSlot: {
    width: '100%',
  },
  middleSpacer: {
    flex: 1,
  },
  bottomSlot: {
    position: 'absolute',
    bottom: 15,
    alignSelf: 'center',
    zIndex: 3,
  },
});
