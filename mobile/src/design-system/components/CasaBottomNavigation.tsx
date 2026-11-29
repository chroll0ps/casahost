import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  PanResponder,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Home,
  LayoutGrid,
  Zap,
  Clock,
  User,
} from 'lucide-react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { sizing } from '../tokens/sizing';
import { spacing } from '../tokens/spacing';

export interface NavItem {
  key: string;
  label: string;
  icon: (props: { color: string; size: number }) => React.ReactNode;
}

export const DEFAULT_NAV_ITEMS: NavItem[] = [
  {
    key: 'Home',
    label: 'Home',
    icon: ({ color, size }) => <Home color={color} size={size} strokeWidth={2} />,
  },
  {
    key: 'Rooms',
    label: 'Rooms',
    icon: ({ color, size }) => <LayoutGrid color={color} size={size} strokeWidth={2} />,
  },
  {
    key: 'Automations',
    label: 'Automations',
    icon: ({ color, size }) => <Zap color={color} size={size} strokeWidth={2} />,
  },
  {
    key: 'Schedule',
    label: 'Schedule',
    icon: ({ color, size }) => <Clock color={color} size={size} strokeWidth={2} />,
  },
  {
    key: 'Profile',
    label: 'Profile',
    icon: ({ color, size }) => <User color={color} size={size} strokeWidth={2} />,
  },
];

export interface CasaBottomNavigationProps {
  activeKey: string;
  onSelect: (key: string) => void;
  items?: NavItem[];
  style?: ViewStyle;
  showLabels?: boolean;
}

/**
 * CasaBottomNavigation
 * 
 * Floating liquid-glass navigation bar with a draggable active indicator.
 * Features:
 * - Safe-area aware translucent surface with a restrained highlight edge
 * - Active indicator snaps to the nearest destination when dragged
 * - Existing tab keys, labels, and accessibility semantics remain unchanged
 */
export const CasaBottomNavigation: React.FC<CasaBottomNavigationProps> = ({
  activeKey,
  onSelect,
  items = DEFAULT_NAV_ITEMS,
  style,
  showLabels = false,
}) => {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 12);
  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthRef = useRef(0);
  const activeIndex = Math.max(0, items.findIndex((item) => item.key === activeKey));
  const activeIndexRef = useRef(activeIndex);
  const itemsRef = useRef(items);
  const onSelectRef = useRef(onSelect);
  const draggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const [indicatorX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    activeIndexRef.current = activeIndex;
    itemsRef.current = items;
    onSelectRef.current = onSelect;
  }, [activeIndex, items, onSelect]);

  useEffect(() => {
    trackWidthRef.current = trackWidth;
    if (trackWidth <= 0 || draggingRef.current || items.length === 0) return;

    Animated.spring(indicatorX, {
      toValue: (trackWidth / items.length) * activeIndex,
      useNativeDriver: true,
      tension: 86,
      friction: 12,
    }).start();
  }, [activeIndex, indicatorX, items.length, trackWidth]);

  const handleTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      trackWidthRef.current = width;
      setTrackWidth(width);
    }
  }, []);

  const finishDrag = useCallback((dx: number) => {
    const currentTrackWidth = trackWidthRef.current;
    const currentItems = itemsRef.current;
    if (currentTrackWidth <= 0 || currentItems.length === 0) {
      draggingRef.current = false;
      return;
    }

    const itemWidth = currentTrackWidth / currentItems.length;
    const maxOffset = currentTrackWidth - itemWidth;
    const nextOffset = Math.max(0, Math.min(maxOffset, dragStartXRef.current + dx));
    const nextIndex = Math.max(0, Math.min(currentItems.length - 1, Math.round(nextOffset / itemWidth)));
    draggingRef.current = false;
    onSelectRef.current(currentItems[nextIndex].key);
    Animated.spring(indicatorX, {
      toValue: nextIndex * itemWidth,
      useNativeDriver: true,
      tension: 86,
      friction: 12,
    }).start();
  }, [indicatorX]);

  const [panResponder, setPanResponder] = useState<ReturnType<typeof PanResponder.create> | null>(null);

  useEffect(() => {
    const responder = PanResponder.create({
      // Let child tab buttons own taps; the track only claims horizontal drags.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 4,
      onPanResponderGrant: () => {
        draggingRef.current = true;
        const itemWidth = trackWidthRef.current / Math.max(itemsRef.current.length, 1);
        dragStartXRef.current = activeIndexRef.current * itemWidth;
        indicatorX.stopAnimation();
      },
      onPanResponderMove: (_, gesture) => {
        const itemWidth = trackWidthRef.current / Math.max(itemsRef.current.length, 1);
        const maxOffset = Math.max(0, trackWidthRef.current - itemWidth);
        const nextOffset = Math.max(0, Math.min(maxOffset, dragStartXRef.current + gesture.dx));
        indicatorX.setValue(nextOffset);
      },
      onPanResponderRelease: (_, gesture) => finishDrag(gesture.dx),
      onPanResponderTerminate: (_, gesture) => finishDrag(gesture.dx),
      onPanResponderTerminationRequest: () => false,
    });
    setPanResponder(responder);
  }, [finishDrag, indicatorX]);

  const handleTabPress = useCallback((key: string) => {
    onSelect(key);
  }, [onSelect]);

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.outerContainer,
        { bottom: bottomInset },
        style,
      ]}
    >
      <View style={styles.capsule}>
        <View pointerEvents="none" style={styles.capsuleHighlight} />
        <View
          style={styles.tabsTrack}
          onLayout={handleTrackLayout}
          {...(panResponder?.panHandlers ?? {})}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activeIndicator,
              {
                width: trackWidth > 0 ? trackWidth / Math.max(items.length, 1) : 0,
                transform: [{ translateX: indicatorX }],
              },
            ]}
          />
          {items.map((item) => {
            const isActive = activeKey === item.key;
            const iconColor = isActive ? colors.primary : colors.navDarkInactive;

            return (
              <TouchableOpacity
                key={item.key}
                activeOpacity={0.8}
                onPress={() => handleTabPress(item.key)}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: isActive }}
                style={styles.tabItem}
              >
                <View style={styles.iconWrapper}>
                  {item.icon({ color: iconColor, size: sizing.iconBase })}
                </View>
                {showLabels ? (
                  <Text
                    style={[
                      typography.navLabel,
                      styles.label,
                      { color: isActive ? colors.primary : colors.navDarkInactive },
                    ]}
                  >
                    {item.label}
                  </Text>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    alignItems: 'center',
    zIndex: 100,
  },
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 400,
    height: 72,
    // Near-black translucency gives the bar the weight of a premium glass
    // object while allowing a small amount of the screen to show through.
    backgroundColor: 'rgba(16, 20, 26, 0.94)',
    borderRadius: radii.floatingNav,
    paddingHorizontal: spacing.xs,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
    shadowColor: '#050609',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.38,
    shadowRadius: 20,
    elevation: 10,
  },
  capsuleHighlight: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  tabsTrack: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  activeIndicator: {
    position: 'absolute',
    left: 0,
    top: 8,
    bottom: 8,
    borderRadius: 24,
    // Clear frosted selection surface over the premium dark capsule.
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    shadowColor: '#FFFFFF',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.10,
    shadowRadius: 10,
    elevation: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    zIndex: 1,
  },
  iconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 2,
  },
});
