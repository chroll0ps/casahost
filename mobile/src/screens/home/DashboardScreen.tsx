/**
 * CASAHOST Owner Mobile — Home / Dashboard Screen
 * 
 * Strict visual reconstruction of:
 * `design-reference v3/dashbaord.png`
 * 
 * Connected 100% to real Spring Boot backend contracts:
 * - GET /api/auth/me (via useAuthStore)
 * - GET /api/owner/properties
 * - GET /api/owner/properties/{id}/rooms
 * - GET /api/owner/properties/{id}/devices
 * - GET /api/owner/scenes?propertyId={id}
 * - GET /api/owner/properties/{id}/activity
 * - POST /api/owner/scenes/{id}/execute
 */

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Image,
  ActivityIndicator,
  Modal,
  Pressable,
  LayoutChangeEvent,
  PanResponder,
  InteractionManager,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  House,
  Power,
  Sun,
  Moon,
  Coffee,
  Sparkles,
  Brain,
  ArrowUpRight,
  Lock,
  Thermometer,
  Film,
  Blinds,
  Lightbulb,
  Activity,
  Clock3,
  Check,
  X,
} from 'lucide-react-native';

import { useAuthStore } from '../../auth/auth-store';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerRooms } from '../../hooks/useRooms';
import { useOwnerPropertyDevices } from '../../hooks/useDevices';
import { useExecuteScene, useOwnerScenes } from '../../hooks/useScenes';
import { useOwnerActivityFeed } from '../../hooks/useActivity';
import { HomeHeroLamp } from '../../components/home/HomeHeroLamp';
import { DeviceIcon } from '../../components/devices/DeviceIcon';
import { CasaDeviceCardBackground } from '../../components/devices/CasaDeviceCardBackground';
import { useDeviceCommand } from '../../hooks/useDeviceCommand';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';
import { applyOptimisticDeviceCapabilities, normalizeDeviceCapabilities } from '../../utils/device-capabilities';
import { deviceService } from '../../services/device-service';
import { OwnerDeviceDto, parseDeviceState, parseDeviceTelemetry } from '../../types/device';
import { SceneSummaryDto } from '../../types/scene';
import { ActivityCategory, ActivityOutcome, OwnerActivitySummaryResponse } from '../../types/activity';
import {
  activityCategoryIcon,
  activityCategoryLabel,
  activityOriginLabel,
  activityOutcomeLabel,
  activityOutcomeTone,
} from '../../utils/activity-presentation';
import { RootStackParamList } from '../../navigation/types';
import { CasaEmptyState, CasaErrorState, CasaSkeleton, colors, shadows } from '../../design-system';
import { useOwnerRecommendations, useRecommendationActions } from '../../hooks/useRecommendations';
import { RecommendationCard } from '../recommendations/RecommendationsScreen';

interface DashboardDeviceCardProps {
  device: OwnerDeviceDto;
  onPress: () => void;
}

const DashboardDeviceCard: React.FC<DashboardDeviceCardProps> = ({ device, onPress }) => {
  const confirmedCaps = normalizeDeviceCapabilities(device);
  const telemetry = parseDeviceTelemetry(device.latestTelemetry);
  const isOnline = device.operationalState === 'ONLINE';

  const {
    executeCommand,
    isUpdating,
    optimisticCommands,
  } = useDeviceCommand({
    deviceId: device.id,
    roomId: device.roomId,
    propertyId: device.propertyId,
    deviceName: device.displayName,
  });
  const caps = applyOptimisticDeviceCapabilities(confirmedCaps, optimisticCommands);

  const isLock = device.deviceType === 'DOOR_LOCK' || device.deviceType === 'LOCK';
  const isCurtain = device.deviceType === 'CURTAIN';

  const handleToggle = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (isLock) {
      executeCommand(caps.isLocked === true ? 'UNLOCK' : 'LOCK', undefined, device.statePayload);
    } else if (isCurtain) {
      executeCommand(caps.isOpen === true ? 'CLOSE' : 'OPEN', undefined, device.statePayload);
    } else if (caps.hasPower) {
      executeCommand(caps.isOn === true ? 'TURN_OFF' : 'TURN_ON', undefined, device.statePayload);
    }
  };

  const getPillData = () => {
    if (telemetry.ambientTemperature != null) {
      return {
        text: `${telemetry.ambientTemperature}°C`,
        style: styles.devicePillTemp,
        textStyle: styles.devicePillTextBlue,
      };
    }
    if (caps.currentBrightness != null) {
      return {
        text: `${caps.currentBrightness}%`,
        style: styles.devicePillOrange,
        textStyle: styles.devicePillTextOrange,
      };
    }
    if (caps.currentPosition != null) {
      return {
        text: `${caps.currentPosition}%`,
        style: styles.devicePillOrange,
        textStyle: styles.devicePillTextOrange,
      };
    }
    if (isCurtain) {
      const text = caps.isOpen === true ? 'Open' : caps.isOpen === false ? 'Closed' : '—';
      return {
        text,
        style: caps.isOpen ? styles.devicePillOrange : styles.devicePillGreen,
        textStyle: caps.isOpen ? styles.devicePillTextOrange : styles.devicePillTextGreen,
      };
    }
    if (isLock) {
      const text = caps.isLocked === true ? 'Locked' : caps.isLocked === false ? 'Unlocked' : '—';
      return {
        text,
        style: styles.devicePillGreen,
        textStyle: styles.devicePillTextGreen,
      };
    }
    if (telemetry.gasPpm != null) {
      return {
        text: `${telemetry.gasPpm} PPM`,
        style: styles.devicePillOrange,
        textStyle: styles.devicePillTextOrange,
      };
    }
    return {
      text: isOnline ? 'Active' : 'Offline',
      style: isOnline ? styles.devicePillGreen : styles.devicePillGray,
      textStyle: isOnline ? styles.devicePillTextGreen : styles.devicePillTextGray,
    };
  };

  const pill = getPillData();
  const isToggleActive = isLock ? caps.isLocked === true : isCurtain ? caps.isOpen === true : Boolean(caps.isOn);
  const canToggle = isLock || isCurtain || caps.hasPower;

  return (
    <TouchableOpacity
      style={styles.deviceCard}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`View ${device.displayName} details`}
    >
      <CasaDeviceCardBackground deviceType={device.deviceType} />

      <View style={styles.deviceCardTop}>
        <DeviceIcon
          type={device.deviceType}
          size={18}
          badgeSize={38}
        />
        {canToggle ? (
          <TouchableOpacity
            style={[
              styles.devicePowerDot,
              isToggleActive && styles.devicePowerDotActive,
            ]}
            disabled={!caps.isAvailable || (isCurtain && caps.isOpen == null)}
            onPress={handleToggle}
            accessibilityRole="switch"
            accessibilityLabel={`Toggle ${device.displayName}`}
            accessibilityState={{ checked: isToggleActive }}
          >
            {isUpdating ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : isCurtain ? (
              <Blinds size={12} color={isToggleActive ? '#FFFFFF' : '#717784'} />
            ) : isLock ? (
              <Lock size={12} color={isToggleActive ? '#FFFFFF' : '#717784'} />
            ) : (
              <Power size={12} color={isToggleActive ? '#FFFFFF' : '#717784'} />
            )}
          </TouchableOpacity>
        ) : (
          <View style={[styles.statusDot, isOnline ? styles.statusDotGreen : styles.statusDotGray]} />
        )}
      </View>

      <Text style={styles.deviceCardTitle} numberOfLines={1}>
        {device.displayName}
      </Text>

      <Text style={styles.deviceCardSubtitle} numberOfLines={1}>
        {device.roomName || (isOnline ? 'Available' : 'Unavailable')}
      </Text>

      <View style={styles.devicePillWrapper}>
        <View style={[styles.devicePill, pill.style]}>
          <Text style={[styles.devicePillText, pill.textStyle]}>
            {pill.text}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
};

interface DashboardBrightnessControlProps {
  device: OwnerDeviceDto;
  value: number | null | undefined;
}

/**
 * Keeps the approved dashboard line treatment while adding a single,
 * release-to-commit gesture. The local draft is only a visual preview; the
 * device query remains authoritative and is reconciled by useDeviceCommand.
 */
const DashboardBrightnessControl: React.FC<DashboardBrightnessControlProps> = ({ device, value }) => {
  const caps = normalizeDeviceCapabilities(device);
  const { executeCommand, isUpdating } = useDeviceCommand({
    deviceId: device.id,
    roomId: device.roomId,
    propertyId: device.propertyId,
    deviceName: device.displayName,
  });
  const [trackWidth, setTrackWidth] = useState(0);
  const [previewValue, setPreviewValue] = useState<number | null>(null);
  const disabled = !caps.hasBrightness || !caps.isAvailable;
  const previewRef = React.useRef<number | null>(null);
  const committedRef = React.useRef(false);
  const widthRef = React.useRef(0);
  const valueRef = React.useRef(value);

  React.useEffect(() => {
    valueRef.current = value;
    // Clear a preview once the realtime/query state confirms it, or after a
    // rejected/failed command has released the command lock.
    if (previewValue != null && committedRef.current) {
      if (value != null && Math.abs(value - previewValue) <= 1) {
        previewRef.current = null;
        committedRef.current = false;
      } else if (!isUpdating) {
        previewRef.current = null;
        committedRef.current = false;
      }
    }
  }, [disabled, isUpdating, previewValue, value]);

  React.useEffect(() => {
    if (previewRef.current == null && previewValue != null) {
      const clearTimer = setTimeout(() => setPreviewValue(null), 0);
      return () => clearTimeout(clearTimer);
    }
    return undefined;
  }, [isUpdating, previewValue, value]);

  const updateDraft = React.useCallback((locationX: number) => {
    if (disabled || widthRef.current <= 0) return;
    const next = Math.max(0, Math.min(100, Math.round((locationX / widthRef.current) * 100)));
    committedRef.current = false;
    previewRef.current = next;
    setPreviewValue((current) => (current === next ? current : next));
  }, [disabled]);

  const commitDraft = React.useCallback(() => {
    const draft = previewRef.current;
    const current = valueRef.current;
    if (draft == null || disabled || (current != null && Math.abs(draft - current) <= 0)) {
      previewRef.current = null;
      committedRef.current = false;
      setPreviewValue(null);
      return;
    }
    committedRef.current = true;
    executeCommand('SET_BRIGHTNESS', { brightness: draft }, device.statePayload);
  }, [device.statePayload, disabled, executeCommand]);

  // The responder intentionally closes over stable gesture callbacks; those
  // callbacks read refs only from native gesture handlers, never during render.
  // eslint-disable-next-line react-hooks/refs
  const panResponder = React.useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !disabled,
    onMoveShouldSetPanResponder: () => !disabled,
    onPanResponderGrant: (event) => updateDraft(event.nativeEvent.locationX),
    onPanResponderMove: (event) => updateDraft(event.nativeEvent.locationX),
    onPanResponderRelease: () => commitDraft(),
    onPanResponderTerminate: () => commitDraft(),
    onPanResponderTerminationRequest: () => false,
  }), [commitDraft, disabled, updateDraft]);

  const displayedValue = previewValue ?? value;
  const percent = displayedValue == null ? 0 : Math.max(0, Math.min(100, displayedValue));
  const handleTrackLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      widthRef.current = width;
      setTrackWidth(width);
    }
  };

  return (
    <View style={styles.brightnessBox}>
      <View style={styles.brightnessHeaderRow}>
        <Text style={styles.brightnessLabel}>Brightness</Text>
        <Text style={styles.brightnessValue}>
          {displayedValue != null ? `${Math.round(displayedValue)}%` : '—'}
        </Text>
      </View>
      <View
        style={[styles.sliderTrackRow, disabled && styles.sliderTrackRowDisabled]}
        accessibilityRole="adjustable"
        accessibilityLabel="Adjust brightness"
        accessibilityValue={{ min: 0, max: 100, now: displayedValue ?? undefined }}
      >
        <Sun size={12} color="#9CA3AF" />
        <View
          style={styles.sliderTrackHitArea}
          onLayout={handleTrackLayout}
          {...panResponder.panHandlers}
          testID="dashboard-brightness-control"
        >
          <View style={styles.sliderTrack}>
            <View style={[styles.sliderProgress, { width: trackWidth > 0 ? `${percent}%` : '0%' }]} />
            {displayedValue != null && (
              <View style={[styles.sliderThumb, { left: `${percent}%` }]} />
            )}
          </View>
        </View>
        <Sun size={16} color={caps.isOn ? '#FF5A0A' : '#9CA3AF'} />
      </View>
    </View>
  );
};

function formatActivityTime(createdAt?: string | null): string {
  if (!createdAt) return 'Recently';
  const timestamp = new Date(createdAt).getTime();
  if (!Number.isFinite(timestamp)) return 'Recently';
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (elapsedMinutes < 1) return 'Just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h ago`;
  const elapsedDays = Math.floor(elapsedHours / 24);
  return elapsedDays === 1 ? 'Yesterday' : `${elapsedDays}d ago`;
}

function activityTone(outcome: ActivityOutcome): { color: string; backgroundColor: string } {
  return activityOutcomeTone(outcome);
}

function activityIcon(category: ActivityCategory, color: string) {
  switch (activityCategoryIcon(category)) {
    case 'device': return <House size={16} color={color} strokeWidth={2} />;
    case 'scene': return <Sparkles size={16} color={color} strokeWidth={2} />;
    case 'automation': return <Activity size={16} color={color} strokeWidth={2} />;
    case 'schedule': return <Clock3 size={16} color={color} strokeWidth={2} />;
  }
}

function getDashboardSceneIcon(
  scene: SceneSummaryDto,
  isActive: boolean,
  isBusy: boolean
) {
  if (isBusy) {
    return (
      <ActivityIndicator
        size="small"
        color="#FF5A0A"
        style={{ transform: [{ scale: 0.65 }] }}
      />
    );
  }
  const color = isActive ? '#FF5A0A' : '#717784';
  const strokeWidth = isActive ? 2.3 : 1.9;
  const name = (scene.name || '').toLowerCase();
  const iconKey = ((scene as any).iconKey || (scene as any).icon || '').toLowerCase();
  const query = `${name} ${iconKey}`;

  if (query.includes('sun') || query.includes('morning') || query.includes('day') || query.includes('wake')) {
    return <Sun size={17} color={color} strokeWidth={strokeWidth} />;
  }
  if (query.includes('moon') || query.includes('night') || query.includes('sleep') || query.includes('bed')) {
    return <Moon size={15} color={color} strokeWidth={strokeWidth} />;
  }
  if (query.includes('coffee') || query.includes('breakfast') || query.includes('tea') || query.includes('relax')) {
    return <Coffee size={16} color={color} strokeWidth={strokeWidth} />;
  }
  if (query.includes('movie') || query.includes('cinema') || query.includes('film') || query.includes('tv')) {
    return <Film size={16} color={color} strokeWidth={strokeWidth} />;
  }
  if (query.includes('light') || query.includes('lamp') || query.includes('glow')) {
    return <Lightbulb size={17} color={color} strokeWidth={strokeWidth} />;
  }
  return <Sparkles size={16} color={color} strokeWidth={strokeWidth} />;
}

export const DashboardScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [backgroundReady, setBackgroundReady] = useState(false);

  // Activity is intentionally below the first interactive dashboard frame.
  // Let the hero/devices surface render and become tappable before starting
  // this non-critical history read, so background HTTP work cannot delay an
  // interactive device command during cold navigation.
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setBackgroundReady(true));
    // Some development/test environments never drain InteractionManager's
    // queue. A zero-delay fallback keeps the non-critical query from being
    // left disabled indefinitely without delaying the first committed frame.
    const fallback = setTimeout(() => setBackgroundReady(true), 0);
    return () => {
      task.cancel();
      clearTimeout(fallback);
    };
  }, []);

  const user = useAuthStore((s) => s.user);
  const canUseIntelligence = user?.role === 'OWNER' || user?.role === 'VIP_OWNER';
  const selectedPropertyId = useAppStore((s) => s.selectedPropertyId);
  const setSelectedPropertyId = useAppStore((s) => s.setSelectedPropertyId);

  // Queries
  const {
    data: properties,
    isFetching: isPropertiesFetching,
    isStale: isPropertiesStale,
    refetch: refetchProperties,
  } = useOwnerProperties();

  // Mandate #3: Resolve effective property (0: null, 1: auto, 2+: explicit selection)
  const effectivePropertyId = useMemo(() => {
    return resolveEffectivePropertyId(selectedPropertyId, properties);
  }, [selectedPropertyId, properties]);

  // If 1 property was returned and no selection was active, set it in memory
  React.useEffect(() => {
    if (properties && properties.length === 1 && selectedPropertyId !== properties[0].id) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [properties, selectedPropertyId, setSelectedPropertyId]);

  const activeProperty = useMemo(() => {
    return properties?.find((p) => p.id === effectivePropertyId);
  }, [properties, effectivePropertyId]);

  const {
    data: rooms,
    isFetching: isRoomsFetching,
    isStale: isRoomsStale,
    refetch: refetchRooms,
  } = useOwnerRooms(effectivePropertyId);

  const {
    data: devices,
    isLoading: isDevicesLoading,
    isFetching: isDevicesFetching,
    isStale: isDevicesStale,
    refetch: refetchDevices,
  } = useOwnerPropertyDevices(effectivePropertyId);

  const {
    data: scenes,
    isFetching: isScenesFetching,
    isStale: isScenesStale,
    refetch: refetchScenes,
  } = useOwnerScenes(effectivePropertyId);

  const activityQuery = useOwnerActivityFeed(effectivePropertyId, 'ALL', 5, backgroundReady);
  const recommendationsQuery = useOwnerRecommendations(effectivePropertyId);
  const recommendationActions = useRecommendationActions(effectivePropertyId);
  const activity = useMemo(
    // The API contract is a page object. Keep the projection defensive so a
    // transiently malformed/legacy response cannot crash the entire
    // dashboard while the next authoritative refetch is in flight.
    () => activityQuery.data?.pages.flatMap((page) => (
      page && Array.isArray(page.items) ? page.items : []
    )) ?? [],
    [activityQuery.data]
  );
  const isActivityLoading = activityQuery.isLoading;
  const isActivityError = activityQuery.isError;
  const refetchActivity = activityQuery.refetch;

  // Mandates #3 & #4: Refetch authoritative state when returning to Dashboard tab
  useFocusEffect(
    useCallback(() => {
      if (isDevicesStale && !isDevicesFetching) void refetchDevices();
      if (isPropertiesStale && !isPropertiesFetching) void refetchProperties();
      if (isRoomsStale && !isRoomsFetching) void refetchRooms();
      if (isScenesStale && !isScenesFetching) void refetchScenes();
      if (backgroundReady && activityQuery.isStale && !activityQuery.isFetching) void refetchActivity();
    }, [activityQuery.isFetching, activityQuery.isStale, backgroundReady, isDevicesFetching, isDevicesStale, isPropertiesFetching, isPropertiesStale, isRoomsFetching, isRoomsStale, isScenesFetching, isScenesStale, refetchActivity, refetchDevices, refetchProperties, refetchRooms, refetchScenes])
  );

  const { mutate: executeScene, isPending: isExecutingScene, isSceneBusy } = useExecuteScene(effectivePropertyId);
  const [sceneExecutionError, setSceneExecutionError] = useState<string | null>(null);
  const [activeSceneId, setActiveSceneId] = useState<number | null>(null);
  const { showFeedback } = useCommandFeedback();

  const handleExecuteScene = useCallback(
    (sceneOrId: SceneSummaryDto | number) => {
      const sceneId = typeof sceneOrId === 'number' ? sceneOrId : sceneOrId.id;
      const sceneName =
        typeof sceneOrId === 'number'
          ? scenes?.find((s) => s.id === sceneId)?.name || 'Scene'
          : sceneOrId.name;
      setSceneExecutionError(null);
      setActiveSceneId(sceneId);
      executeScene(sceneId, {
        onSuccess: () => {
          showFeedback({
            type: 'success',
            title: `${sceneName} Active`,
            subtitle: 'Ambiance applied across all devices',
          });
        },
        onError: (error) => {
          showFeedback({
            type: 'error',
            title: `${sceneName} · Could not activate`,
            subtitle: 'Please check connectivity and try again.',
          });
          setSceneExecutionError(
            error?.message || 'Scene execution failed. Please check connectivity and retry.'
          );
        },
      });
    },
    [executeScene, scenes, showFeedback]
  );

  // Bulk device quick action toggle state
  const [inFlightQuickAction, setInFlightQuickAction] = useState<string | null>(null);

  const handleToggleQuickAction = useCallback(
    async (actionId: string, defaultVal: boolean) => {
      if (!devices || inFlightQuickAction) return;
      setInFlightQuickAction(actionId);

      try {
        if (actionId === 'lights') {
          const lightDevices = devices.filter((d) => d.deviceType === 'LIGHT');
          const targetCommand = defaultVal ? 'TURN_OFF' : 'TURN_ON';
          await Promise.all(
            lightDevices.map((d) => deviceService.executeCommand(d.id, targetCommand))
          );
          refetchDevices();
        } else if (actionId === 'doors') {
          const doorDevices = devices.filter(
            (d) => d.deviceType === 'DOOR_LOCK' || d.deviceType === 'LOCK'
          );
          const targetCommand = defaultVal ? 'UNLOCK' : 'LOCK';
          await Promise.all(
            doorDevices.map((d) => deviceService.executeCommand(d.id, targetCommand))
          );
          refetchDevices();
        } else if (actionId === 'curtains') {
          const curtainDevices = devices.filter((d) => d.deviceType === 'CURTAIN');
          const targetCommand = defaultVal ? 'OPEN' : 'CLOSE';
          await Promise.all(
            curtainDevices.map((d) => deviceService.executeCommand(d.id, targetCommand))
          );
          refetchDevices();
        } else if (actionId === 'climate') {
          const climateDevices = devices.filter(
            (d) => d.deviceType === 'AIR_CONDITIONER' || d.deviceType === 'HVAC'
          );
          const targetCommand = defaultVal ? 'TURN_OFF' : 'TURN_ON';
          await Promise.all(
            climateDevices.map((d) => deviceService.executeCommand(d.id, targetCommand))
          );
          refetchDevices();
        }
      } catch {
        // error handled
      } finally {
        setInFlightQuickAction(null);
      }
    },
    [devices, inFlightQuickAction, refetchDevices]
  );

  // Dynamically derive bulk quick action items from active property's real devices
  const quickActions = useMemo(() => {
    if (!devices || devices.length === 0) return [];

    const items: {
      id: string;
      title: string;
      subtitle: string;
      isToggled: boolean;
      defaultVal: boolean;
      icon: React.ReactNode;
      iconBg: string;
    }[] = [];

    // 1. All Lights
    const lightDevices = devices.filter((d) => d.deviceType === 'LIGHT');
    if (lightDevices.length > 0) {
      const onCount = lightDevices.filter((d) => parseDeviceState(d.statePayload).isOn).length;
      const isToggled = onCount > 0;
      items.push({
        id: 'lights',
        title: 'All Lights',
        subtitle: isToggled ? `${onCount} On` : 'All Off',
        isToggled,
        defaultVal: isToggled,
        icon: <Lightbulb size={20} color="#FF5A0A" />,
        iconBg: '#FFF4ED',
      });
    }

    // 2. All Doors / Locks
    const doorDevices = devices.filter(
      (d) => d.deviceType === 'LOCK' || d.deviceType === 'DOOR_LOCK'
    );
    if (doorDevices.length > 0) {
      const lockedCount = doorDevices.filter((d) => {
        const s = parseDeviceState(d.statePayload);
        return s.isLocked ?? !s.isOn;
      }).length;
      const isToggled = lockedCount === doorDevices.length;
      items.push({
        id: 'doors',
        title: 'All Doors',
        subtitle: isToggled ? 'All Locked' : `${doorDevices.length - lockedCount} Unlocked`,
        isToggled,
        defaultVal: isToggled,
        icon: <Lock size={20} color="#17191D" />,
        iconBg: '#F3F4F6',
      });
    }

    // 3. All Climate / AC
    const climateDevices = devices.filter(
      (d) =>
        d.deviceType === 'HVAC' ||
        d.deviceType === 'THERMOSTAT' ||
        d.deviceType === 'AIR_CONDITIONER' ||
        d.deviceType === 'HEATING'
    );
    if (climateDevices.length > 0) {
      const activeClimate = climateDevices.filter((d) => parseDeviceState(d.statePayload).isOn).length;
      const isToggled = activeClimate > 0;
      items.push({
        id: 'climate',
        title: 'All Climate',
        subtitle: isToggled ? 'Active' : 'All Idle',
        isToggled,
        defaultVal: isToggled,
        icon: <Thermometer size={20} color="#0284C7" />,
        iconBg: '#F0F9FF',
      });
    }

    // 4. Repeated Devices: TVs / Media / Entertainment
    const tvDevices = devices.filter(
      (d) =>
        d.displayName.toLowerCase().includes('tv') ||
        d.displayName.toLowerCase().includes('television') ||
        d.displayName.toLowerCase().includes('media')
    );
    if (tvDevices.length > 0) {
      const activeTvs = tvDevices.filter((d) => parseDeviceState(d.statePayload).isOn).length;
      const isToggled = activeTvs > 0;
      items.push({
        id: 'tvs',
        title: tvDevices.length > 1 ? 'All TVs' : 'Living TV',
        subtitle: isToggled ? (tvDevices.length > 1 ? `${activeTvs} Active` : 'Active') : 'All Off',
        isToggled,
        defaultVal: isToggled,
        icon: <Film size={20} color="#7C3AED" />,
        iconBg: '#F5F3FF',
      });
    }

    // 5. Curtains / Blinds
    const curtainDevices = devices.filter((d) => d.deviceType === 'CURTAIN');
    if (curtainDevices.length > 0) {
      const openCount = curtainDevices.filter((d) => {
        const s = parseDeviceState(d.statePayload);
        return s.isOn;
      }).length;
      const isToggled = openCount > 0;
      items.push({
        id: 'curtains',
        title: 'All Blinds',
        subtitle: isToggled ? 'Open' : 'Closed',
        isToggled,
        defaultVal: isToggled,
        icon: <Blinds size={20} color="#10B981" />,
        iconBg: '#ECFDF5',
      });
    }

    return items;
  }, [devices]);

  const [isPropertySwitcherVisible, setIsPropertySwitcherVisible] = useState(false);

  // Local active room filter: null = "All"
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);

  // Pull to refresh handler
  const [isRefreshing, setIsRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await Promise.all([
      refetchProperties(),
      refetchRooms(),
      refetchDevices(),
      refetchScenes(),
      refetchActivity(),
    ]);
    setIsRefreshing(false);
  }, [refetchActivity, refetchProperties, refetchRooms, refetchDevices, refetchScenes]);

  // Time-of-day greeting
  const greetingTime = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  // Mandate #2 / M3-R2: Find featured light device deterministically in active room/property
  // Deterministic presentation rule:
  // 1. Filter legitimate LIGHT devices within scope (selected room if chosen, otherwise property)
  // 2. If 0 lights: return null
  // 3. If 1 light: return that light
  // 4. If >1 lights: sort deterministically by displayName (alphabetical) then id ascending (stable tie-breaker)
  const featuredLightDevice = useMemo(() => {
    if (!devices || devices.length === 0) return null;
    const roomLights = (
      selectedRoomId
        ? devices.filter((d) => d.roomId === selectedRoomId)
        : devices
    ).filter((d) => d.deviceType === 'LIGHT');

    if (roomLights.length === 0) return null;
    if (roomLights.length === 1) return roomLights[0];

    return [...roomLights].sort((a, b) => {
      const nameCompare = a.displayName.localeCompare(b.displayName);
      if (nameCompare !== 0) return nameCompare;
      return a.id - b.id;
    })[0];
  }, [devices, selectedRoomId]);

  const parsedFeaturedState = useMemo(() => {
    return parseDeviceState(featuredLightDevice?.statePayload);
  }, [featuredLightDevice]);

  // Filter devices for "My Devices" section based on room selection
  const filteredDevices = useMemo(() => {
    if (!devices) return [];
    if (!selectedRoomId) return devices;
    return devices.filter((d) => d.roomId === selectedRoomId);
  }, [devices, selectedRoomId]);

  return (
    <View style={[styles.screenContainer, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 90 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {/* TOP HEADER */}
        <View style={styles.headerRow}>
          <View style={styles.userInfoBlock}>
            {user?.photoUrl ? (
              <Image source={{ uri: user.photoUrl }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarInitials}>
                  {user?.firstName?.[0] || 'O'}
                  {user?.lastName?.[0] || ''}
                </Text>
              </View>
            )}
            <View style={styles.userTextContainer}>
              <Text style={styles.userNameText}>
                Hi, {user?.firstName || 'Owner'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.greetingText}>{greetingTime}</Text>
                {activeProperty?.name && (
                  <>
                    <Text style={styles.greetingText}> • </Text>
                    <Text style={styles.greetingText}>{activeProperty.name}</Text>
                  </>
                )}
              </View>
            </View>

          </View>

          {/* Action Buttons: Flagship House / Property Switcher */}
          <View style={styles.headerActionsBlock}>
            <TouchableOpacity
              style={styles.headerIconButton}
              activeOpacity={0.8}
              onPress={() => setIsPropertySwitcherVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Switch active property"
            >
              <House size={20} color={colors.textPrimary} strokeWidth={1.8} />
            </TouchableOpacity>

          </View>
        </View>


        {/* MAIN TITLE */}
        <View style={styles.titleContainer}>
          <Text style={styles.mainTitleText}>
            Your Smart{'\n'}Home Overview
          </Text>
        </View>

        {/* MULTI-PROPERTY UNSELECTED EMPTY PROMPT */}
        {properties && properties.length > 1 && !effectivePropertyId && (
          <View style={styles.emptyPropertyCard}>
            <Text style={styles.emptyPropertyTitle}>Select a Property</Text>
            <Text style={styles.emptyPropertySubtitle}>
              You have {properties.length} authorized properties. Please select one to view its overview.
            </Text>
            <TouchableOpacity
              style={styles.selectPropertyButton}
              onPress={() => navigation.navigate('MyProperties')}
              accessibilityRole="button"
            >
              <Text style={styles.selectPropertyButtonText}>View My Properties</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ROOM FILTER CHIPS (Horizontal Scroll) */}
        {effectivePropertyId && (
          <View style={styles.roomChipsWrapper}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.roomChipsScrollContent}
            >
              <TouchableOpacity
                style={[
                  styles.roomChip,
                  selectedRoomId === null && styles.roomChipSelected,
                ]}
                onPress={() => setSelectedRoomId(null)}
                accessibilityRole="tab"
                accessibilityState={{ selected: selectedRoomId === null }}
              >
                <Text
                  style={[
                    styles.roomChipText,
                    selectedRoomId === null && styles.roomChipTextSelected,
                  ]}
                >
                  All
                </Text>
              </TouchableOpacity>

              {rooms?.map((room) => {
                const isSelected = selectedRoomId === room.id;
                return (
                  <TouchableOpacity
                    key={room.id}
                    style={[styles.roomChip, isSelected && styles.roomChipSelected]}
                    onPress={() => setSelectedRoomId(room.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Text
                      style={[
                        styles.roomChipText,
                        isSelected && styles.roomChipTextSelected,
                      ]}
                    >
                      {room.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* FEATURED HERO CARD (V3 Design Reference) */}
        {effectivePropertyId && (
          <View style={styles.heroCard}>
            <View style={styles.heroCardHeader}>
              <View style={styles.heroTitleColumn}>
                <Text style={styles.heroDeviceName} numberOfLines={1}>
                  {featuredLightDevice ? featuredLightDevice.displayName : 'No lighting device configured'}
                </Text>
                <View style={styles.heroStatusRow}>
                  {featuredLightDevice ? (
                    <>
                      <View
                        style={
                          featuredLightDevice.operationalState === 'ONLINE'
                            ? styles.onlineDot
                            : styles.offlineDot
                        }
                      />
                      <Text style={styles.heroStatusText}>
                        {featuredLightDevice.operationalState === 'ONLINE' ? 'Connected' : 'Offline'} •{' '}
                        {featuredLightDevice.roomName || activeProperty?.name || 'Home'}
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.heroStatusText}>Not configured / Unavailable</Text>
                  )}
                </View>
              </View>

              {/* Power Toggle Button */}
              <TouchableOpacity
                style={[
                  styles.heroPowerButton,
                  Boolean(featuredLightDevice && parsedFeaturedState.isOn) && styles.heroPowerButtonActive,
                ]}
                onPress={async () => {
                  if (!featuredLightDevice) return;
                  try {
                    await deviceService.executeCommand(
                      featuredLightDevice.id,
                      parsedFeaturedState.isOn ? 'TURN_OFF' : 'TURN_ON'
                    );
                    refetchDevices();
                  } catch {
                    // error handled
                  }
                }}
                disabled={!featuredLightDevice}
                accessibilityRole="switch"
                accessibilityLabel="Toggle featured light"
                accessibilityState={{ checked: Boolean(featuredLightDevice && parsedFeaturedState.isOn) }}
              >
                <Power
                  size={18}
                  color={featuredLightDevice && parsedFeaturedState.isOn ? '#FFFFFF' : '#9CA3AF'}
                  strokeWidth={2.2}
                />
              </TouchableOpacity>
            </View>

            {/* Middle Controls & Lamp Illustration */}
            <View style={styles.heroMiddleRow}>
              <View style={styles.heroLeftControls}>
                {featuredLightDevice ? (
                  <DashboardBrightnessControl
                    device={featuredLightDevice}
                    value={parsedFeaturedState.brightness ?? null}
                  />
                ) : (
                  <View style={styles.brightnessBox}>
                    <Text style={styles.brightnessLabel}>Brightness</Text>
                    <Text style={styles.brightnessValue}>—</Text>
                    <View style={styles.sliderTrackRow}>
                      <Sun size={12} color="#9CA3AF" />
                      <View style={styles.sliderTrack}>
                        <View style={[styles.sliderProgress, { width: '0%' }]} />
                      </View>
                      <Sun size={16} color="#9CA3AF" />
                    </View>
                  </View>
                )}
              </View>

                {/* Scene Label */}
              {/* Lamp Illustration (Vector) */}
              <View style={styles.heroLampWrapper}>
                <HomeHeroLamp
                  isOn={Boolean(featuredLightDevice && parsedFeaturedState.isOn)}
                  width={130}
                  height={165}
                />
              </View>
            </View>

            {/* Flagship Scene Section (Full Width across bottom of hero card matching dashbaord.png) */}
            <View style={styles.heroScenesSection}>
              <View style={styles.scenesSectionHeaderRow}>
                <Text style={styles.scenesSectionLabel}>Scene</Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Scenes')}
                  accessibilityRole="button"
                  accessibilityLabel="View all scenes"
                >
                  <Text style={styles.sceneViewAllText}>View all</Text>
                </TouchableOpacity>
              </View>

              {/* 4 Flagship Scene Tiles */}
              <View style={styles.sceneTilesRow}>
                {scenes && scenes.length > 0 ? (
                  scenes.slice(0, 4).map((scene, idx) => {
                    const isBusy =
                      isExecutingScene ||
                      isSceneBusy({ sceneId: scene.id, propertyId: effectivePropertyId });
                    const isSelected =
                      activeSceneId != null
                        ? activeSceneId === scene.id
                        : Boolean(scene.active) ||
                          (idx === 1 && !scenes.some((s) => s.active));

                    return (
                      <TouchableOpacity
                        key={scene.id}
                        style={[styles.sceneTile, isSelected && styles.sceneTileActive]}
                        onPress={() => handleExecuteScene(scene)}
                        disabled={isBusy}
                        accessibilityRole="button"
                        accessibilityLabel={scene.name}
                        activeOpacity={0.75}
                      >
                        <View
                          style={[
                            styles.sceneTileIconWrapper,
                            isSelected && styles.sceneTileIconBadgeActive,
                          ]}
                        >
                          {getDashboardSceneIcon(scene, isSelected, isBusy)}
                        </View>
                        <Text
                          style={[
                            styles.sceneTileText,
                            isSelected && styles.sceneTileTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {scene.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                ) : (
                  <Text style={styles.noScenesText}>No scenes configured</Text>
                )}
              </View>
            </View>
          </View>
        )}

        {/* QUICK ACTIONS SECTION */}
        {effectivePropertyId && canUseIntelligence && (
          <TouchableOpacity
            style={styles.intelligenceEntry}
            onPress={() => navigation.navigate('Assistant')}
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel="Open CASAHOST Intelligence"
          >
            <View style={styles.intelligenceEntryIcon}><Brain size={20} color={colors.primary} /></View>
            <View style={styles.intelligenceEntryCopy}>
              <Text style={styles.intelligenceEntryEyebrow}>CASAHOST INTELLIGENCE</Text>
              <Text style={styles.intelligenceEntryTitle}>A calmer way to run home.</Text>
              <Text style={styles.intelligenceEntryBody}>Ask about your home or review useful suggestions.</Text>
            </View>
            <ArrowUpRight size={18} color={colors.primary} />
          </TouchableOpacity>
        )}

        {effectivePropertyId && (
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionHeading}>Quick Actions</Text>
            {sceneExecutionError && (
              <View style={styles.sceneErrorBanner}>
                <Text style={styles.sceneErrorText}>{sceneExecutionError}</Text>
                <TouchableOpacity
                  onPress={() => setSceneExecutionError(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss scene error"
                >
                  <Text style={styles.sceneErrorDismiss}>Dismiss</Text>
                </TouchableOpacity>
              </View>
            )}
            {/* Dynamic Bulk Device Quick Actions */}
            {quickActions.length === 0 ? (
              <View style={styles.emptyQuickActionsCard}>
                <Sparkles size={20} color="#9CA3AF" style={{ marginBottom: 6 }} />
                <Text style={styles.emptyQuickActionsText}>No quick actions available</Text>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickActionsScrollContent}
              >
                {quickActions.map((action) => (
                  <TouchableOpacity
                    key={action.id}
                    style={[
                      styles.quickActionCard,
                      action.isToggled && styles.quickActionCardActive,
                    ]}
                    activeOpacity={0.7}
                    onPress={() => handleToggleQuickAction(action.id, action.defaultVal)}
                    accessibilityRole="switch"
                    accessibilityLabel={action.title}
                    accessibilityState={{ checked: action.isToggled }}
                  >
                    <View style={styles.quickActionTopRow}>
                      <View
                        style={[
                          styles.quickActionIconCircle,
                          { backgroundColor: action.iconBg },
                        ]}
                      >
                        {action.icon}
                      </View>
                      <View
                        style={[
                          styles.quickActionToggleTrack,
                          action.isToggled && styles.quickActionToggleTrackActive,
                        ]}
                      >
                        <View
                          style={[
                            styles.quickActionToggleThumb,
                            action.isToggled && styles.quickActionToggleThumbActive,
                          ]}
                        />
                      </View>
                    </View>
                    <Text style={styles.quickActionTitle} numberOfLines={1}>
                      {action.title}
                    </Text>
                    <Text
                      style={[
                        styles.quickActionSubtitle,
                        action.isToggled && styles.quickActionSubtitleActive,
                      ]}
                      numberOfLines={1}
                    >
                      {action.subtitle}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        )}

        {effectivePropertyId && (
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeading}>Smart suggestions</Text>
              <TouchableOpacity onPress={() => navigation.navigate('Recommendations')} accessibilityRole="button" accessibilityLabel="View smart suggestions">
                <Text style={styles.viewAllText}>View all</Text>
              </TouchableOpacity>
            </View>
            {recommendationsQuery.isLoading ? <CasaSkeleton height={150} /> : recommendationsQuery.isError ? <CasaErrorState title="Suggestions unavailable" message="Your home controls remain available." onRetry={() => void recommendationsQuery.refetch()} /> : (recommendationsQuery.data ?? []).filter((item) => item.status === 'GENERATED' || item.status === 'PRESENTED').slice(0, 1).map((item) => <RecommendationCard key={item.id} item={item} onAccept={() => navigation.navigate('Recommendations')} onDismiss={() => recommendationActions.dismiss.mutate(item.id)} accepting={false} dismissing={recommendationActions.dismiss.isPending} />).length === 0 ? <CasaEmptyState title="No smart suggestions right now" description="Useful routine suggestions will appear here when there is enough consistent activity." icon={<Sparkles size={24} color={colors.textSecondary} />} /> : null}
          </View>
        )}


        {/* MY DEVICES SECTION */}
        {effectivePropertyId && (
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeading}>My Devices</Text>
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('AllDevices', {
                    propertyId: effectivePropertyId || undefined,
                  })
                }
                accessibilityRole="button"
                accessibilityLabel="View all devices"
              >
                <Text style={styles.viewAllText}>View all</Text>
              </TouchableOpacity>
            </View>

            {isDevicesLoading ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 20 }} />
            ) : filteredDevices.length === 0 ? (
              <View style={styles.emptyDevicesCard}>
                <Text style={styles.emptyDevicesText}>No devices found in this area</Text>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.devicesScrollContent}
              >
                {filteredDevices.map((device) => (
                  <DashboardDeviceCard
                    key={device.id}
                    device={device}
                    onPress={() => navigation.navigate('DeviceDetails', { deviceId: device.id })}
                  />
                ))}
              </ScrollView>
            )}
          </View>
        )}

        {/* ACTIVITY SECTION — canonical property-scoped Activity projection */}
        {effectivePropertyId && (
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeading}>Activity</Text>
              <TouchableOpacity onPress={() => navigation.navigate('Activity')} accessibilityRole="button" accessibilityLabel="View all activity">
                <Text style={styles.viewAllText}>View All</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.activityContainer}>
              {isActivityLoading ? (
                <ActivityIndicator size="small" color={colors.primary} style={styles.activityLoading} />
              ) : isActivityError ? (
                <CasaErrorState
                  title="Activity unavailable"
                  message="We couldn't load recent activity for this property."
                  onRetry={() => refetchActivity()}
                  retryLabel="Retry"
                  style={styles.activityState}
                />
              ) : !activity || activity.length === 0 ? (
                <CasaEmptyState
                  title="No recent activity"
                  description="Activity from this property will appear here as it happens."
                  icon={<Activity size={24} color="#9CA3AF" strokeWidth={1.8} />}
                  style={styles.activityState}
                />
              ) : (
                <View style={styles.activityList}>
                  {activity.slice(0, 5).map((event: OwnerActivitySummaryResponse) => {
                    const tone = activityTone(event.outcome);
                    const category = activityCategoryLabel(event.category);
                    const origin = activityOriginLabel(event.origin);
                    const outcome = activityOutcomeLabel(event.outcome);
                    const context = event.contextLabel || event.relatedResourceName;
                    return (
                      <TouchableOpacity
                        key={event.activityKey}
                        style={styles.activityRow}
                        activeOpacity={0.82}
                        accessibilityRole="button"
                        disabled={!effectivePropertyId || !event.activityKey || (event.propertyId != null && event.propertyId !== effectivePropertyId)}
                        onPress={() => { if (effectivePropertyId && event.activityKey && (event.propertyId == null || event.propertyId === effectivePropertyId)) navigation.navigate('ActivityDetails', { propertyId: effectivePropertyId, activityKey: event.activityKey }); }}
                        accessible
                        accessibilityLabel={`${event.title}, ${outcome}, ${category}`}
                      >
                        <View style={[styles.activityIconCircle, { backgroundColor: tone.backgroundColor }]}>
                          {activityIcon(event.category, tone.color)}
                        </View>
                        <View style={styles.activityCopy}>
                          <Text style={styles.activityDescription} numberOfLines={2}>
                            {event.title}
                          </Text>
                          <Text style={styles.activityMeta}>
                            {event.summary || `${origin} · ${category}`}
                            {' · '}
                            {formatActivityTime(event.occurredAt)}
                            {context ? ` · ${context}` : ''}
                          </Text>
                        </View>
                        <View style={[styles.activitySeverityPill, { backgroundColor: tone.backgroundColor }]}> 
                          <Text style={[styles.activitySeverityText, { color: tone.color }]}> 
                            {outcome}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* FLAGSHIP PROPERTY SWITCHER MODAL / SHEET (Sections 20, 21, 22) */}
      <Modal
        visible={isPropertySwitcherVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsPropertySwitcherVisible(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setIsPropertySwitcherVisible(false)}
        >
          <Pressable style={styles.switcherModalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.switcherModalHeader}>
              <View style={styles.switcherHeaderLeft}>
                <House size={20} color={colors.primary} strokeWidth={2} />
                <Text style={styles.switcherModalTitle}>Switch Property</Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsPropertySwitcherVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close switcher"
              >
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {!properties || properties.length === 0 ? (
              <View style={styles.switcherEmptyBlock}>
                <House size={32} color="#9CA3AF" style={{ marginBottom: 8 }} />
                <Text style={styles.switcherEmptyTitle}>No Authorized Properties</Text>
                <Text style={styles.switcherEmptySubtitle}>
                  There are no active properties associated with your account.
                </Text>
              </View>
            ) : properties.length === 1 ? (
              <View style={styles.singlePropertyBlock}>
                <View style={[styles.propertyOptionCard, styles.propertyOptionCardSelected]}>
                  <View style={styles.propertyOptionIconWrapper}>
                    <House size={20} color={colors.primary} />
                  </View>
                  <View style={styles.propertyOptionTextWrapper}>
                    <Text style={styles.propertyCardNameSelected} numberOfLines={1}>
                      {properties[0].name}
                    </Text>
                    <Text style={styles.propertyCardLocation} numberOfLines={1}>
                      {properties[0].city ? `${properties[0].city}, ` : ''}
                      {properties[0].country || 'Authorized Residence'}
                    </Text>
                  </View>
                  <Check size={18} color={colors.success} strokeWidth={2.5} />
                </View>
                <Text style={styles.singlePropertyHint}>
                  Your account currently manages one authorized property.
                </Text>
              </View>
            ) : (
              <ScrollView
                style={styles.propertyOptionsList}
                showsVerticalScrollIndicator={false}
              >
                {properties.map((prop) => {
                  const isSelected = prop.id === effectivePropertyId;
                  return (
                    <TouchableOpacity
                      key={prop.id}
                      style={[
                        styles.propertyOptionCard,
                        isSelected && styles.propertyOptionCardSelected,
                      ]}
                      activeOpacity={0.8}
                      onPress={() => {
                        setSelectedPropertyId(prop.id); // Memory only per frozen M3 rule
                        setIsPropertySwitcherVisible(false);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Switch to ${prop.name}`}
                    >
                      <View style={styles.propertyOptionIconWrapper}>
                        <House
                          size={20}
                          color={isSelected ? colors.primary : colors.textSecondary}
                        />
                      </View>
                      <View style={styles.propertyOptionTextWrapper}>
                        <Text
                          style={[
                            styles.propertyCardName,
                            isSelected && styles.propertyCardNameSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {prop.name}
                        </Text>
                        <Text style={styles.propertyCardLocation} numberOfLines={1}>
                          {prop.city ? `${prop.city}, ` : ''}
                          {prop.country || 'Authorized Residence'}
                        </Text>
                      </View>
                      {isSelected ? (
                        <View style={styles.selectedBadge}>
                          <Check size={14} color="#FFFFFF" strokeWidth={2.5} />
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};


const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  userInfoBlock: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  userTextContainer: {
    marginLeft: 12,
  },
  userNameText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17191D',
  },
  greetingText: {
    fontSize: 13,
    color: '#717784',
    marginTop: 2,
  },
  headerActionsBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...shadows.card,
  },
  notificationDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF5A0A',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  propertySwitcherBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 16,
  },
  propertySwitcherLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  propertyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#20B15A',
    marginRight: 8,
  },
  propertySwitcherName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#17191D',
    maxWidth: 180,
  },
  propertySwitcherCity: {
    fontSize: 13,
    color: '#717784',
    marginLeft: 6,
  },
  titleContainer: {
    marginBottom: 18,
  },
  mainTitleText: {
    fontSize: 28,
    fontWeight: '800',
    color: '#17191D',
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  emptyPropertyCard: {
    backgroundColor: '#FFFFFF',
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyPropertyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 8,
  },
  emptyPropertySubtitle: {
    fontSize: 14,
    color: '#717784',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 20,
  },
  selectPropertyButton: {
    backgroundColor: '#FF5A0A',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  selectPropertyButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  roomChipsWrapper: {
    marginBottom: 20,
    marginHorizontal: -20,
  },
  roomChipsScrollContent: {
    paddingHorizontal: 20,
    gap: 10,
  },
  roomChip: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  roomChipSelected: {
    backgroundColor: '#FF5A0A',
    borderColor: '#FF5A0A',
  },
  roomChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#17191D',
  },
  roomChipTextSelected: {
    color: '#FFFFFF',
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 24,
    ...shadows.card,
  },
  heroCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  heroTitleColumn: {
    flex: 1,
    marginRight: 12,
  },
  heroDeviceName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#17191D',
  },
  heroStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#20B15A',
    marginRight: 6,
  },
  offlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#9CA3AF',
    marginRight: 6,
  },
  heroStatusText: {
    fontSize: 13,
    color: '#717784',
  },
  heroPowerButton: {
    width: 52,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPowerButtonActive: {
    backgroundColor: '#FF5A0A',
  },
  heroMiddleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroLeftControls: {
    flex: 1,
    marginRight: 10,
  },
  brightnessBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    padding: 14,
    marginBottom: 0,
  },
  brightnessHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brightnessLabel: {
    fontSize: 12,
    color: '#717784',
    marginBottom: 4,
  },
  brightnessValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FF5A0A',
    marginBottom: 10,
  },
  sliderTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sliderTrackRowDisabled: {
    opacity: 0.62,
  },
  sliderTrack: {
    width: '100%',
    height: 4,
    backgroundColor: '#E5E7EB',
    borderRadius: 2,
    position: 'relative',
  },
  sliderTrackHitArea: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
  },
  sliderProgress: {
    height: 4,
    backgroundColor: '#FF5A0A',
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    top: -5,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#FF5A0A',
    marginLeft: -7,
  },
  heroScenesSection: {
    marginTop: 12,
    paddingTop: 0,
  },
  scenesSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 8,
  },
  scenesSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sceneViewAllText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FF5A0A',
  },
  sceneTilesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  sceneTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: 16,
    backgroundColor: '#F5F6F8',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    minHeight: 62,
  },
  sceneTileActive: {
    backgroundColor: '#F5F6F8',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  sceneTileIconWrapper: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  sceneTileIconBadgeActive: {
    borderRadius: 14,
    backgroundColor: '#FFF4ED',
  },
  sceneTileText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#717784',
    marginTop: 4,
    textAlign: 'center',
  },
  sceneTileTextActive: {
    color: '#FF5A0A',
    fontWeight: '700',
  },
  scenePillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  noScenesText: {
    fontSize: 12,
    color: '#9CA3AF',
    paddingVertical: 8,
  },
  scenePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  scenePillActive: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFF7ED',
  },
  scenePillText: {
    fontSize: 12,
    color: '#717784',
    fontWeight: '500',
  },
  scenePillTextActive: {
    color: '#FF5A0A',
    fontWeight: '600',
  },
  heroLampWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  intelligenceEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#F3D8CA',
    backgroundColor: '#FFF9F5',
    marginBottom: 24,
  },
  intelligenceEntryIcon: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF4ED',
  },
  intelligenceEntryCopy: {
    flex: 1,
  },
  intelligenceEntryEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: '#FF5A0A',
  },
  intelligenceEntryTitle: {
    marginTop: 3,
    fontSize: 15,
    fontWeight: '800',
    color: '#17191D',
  },
  intelligenceEntryBody: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 17,
    color: '#717784',
  },
  sectionContainer: {
    marginBottom: 24,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sectionHeading: {
    fontSize: 19,
    fontWeight: '800',
    color: '#17191D',
  },
  viewAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FF5A0A',
  },
  sceneErrorBanner: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sceneErrorText: {
    color: '#B91C1C',
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
    marginRight: 8,
  },
  sceneErrorDismiss: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '700',
  },
  // Quick Actions Bulk Styles
  quickActionsScrollContent: {
    gap: 12,
  },
  quickActionCard: {
    width: 140,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    ...shadows.card,
  },
  quickActionCardActive: {
    borderColor: '#FF5A0A40',
    backgroundColor: '#FFFFFF',
  },
  quickActionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  quickActionIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionToggleTrack: {
    width: 38,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#E5E7EB',
    padding: 2,
    justifyContent: 'center',
  },
  quickActionToggleTrackActive: {
    backgroundColor: '#FF5A0A',
  },
  quickActionToggleThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    ...shadows.card,
  },
  quickActionToggleThumbActive: {
    alignSelf: 'flex-end',
  },
  quickActionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 4,
  },
  quickActionSubtitle: {
    fontSize: 12,
    color: '#717784',
    fontWeight: '500',
  },
  quickActionSubtitleActive: {
    color: '#FF5A0A',
    fontWeight: '600',
  },
  emptyQuickActionsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyQuickActionsText: {
    fontSize: 13,
    color: '#717784',
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 17, 21, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  switcherModalCard: {
    width: '100%',
    maxHeight: '75%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    ...shadows.card,
  },
  switcherModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E6E8EC',
  },
  switcherHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  switcherModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#17191D',
  },
  switcherEmptyBlock: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  switcherEmptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 4,
  },
  switcherEmptySubtitle: {
    fontSize: 13,
    color: '#717784',
    textAlign: 'center',
    lineHeight: 16,
  },
  singlePropertyBlock: {
    paddingVertical: 4,
  },
  singlePropertyHint: {
    fontSize: 12,
    color: '#717784',
    textAlign: 'center',
    marginTop: 12,
  },
  propertyOptionsList: {
    maxHeight: 320,
  },
  propertyOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    backgroundColor: '#F8F9FA',
    marginBottom: 10,
  },
  propertyOptionCardSelected: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  propertyOptionIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  propertyOptionTextWrapper: {
    flex: 1,
  },
  propertyCardName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17191D',
  },
  propertyCardNameSelected: {
    color: '#FF5A0A',
  },
  propertyCardLocation: {
    fontSize: 12,
    color: '#717784',
    marginTop: 2,
  },
  selectedBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
  },

  emptyDevicesCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    alignItems: 'center',
  },
  emptyDevicesText: {
    fontSize: 14,
    color: '#717784',
  },
  devicesScrollContent: {
    gap: 12,
  },
  deviceCard: {
    width: 140,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    position: 'relative',
    overflow: 'hidden',
    ...shadows.card,
  },
  deviceCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },

  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusDotGreen: {
    backgroundColor: '#20B15A',
  },
  statusDotGray: {
    backgroundColor: '#9CA3AF',
  },
  devicePowerDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  devicePowerDotActive: {
    backgroundColor: '#FF5A0A',
  },
  deviceCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#17191D',
    marginBottom: 3,
  },
  deviceCardSubtitle: {
    fontSize: 12,
    color: '#717784',
    marginBottom: 12,
  },
  devicePillWrapper: {
    alignItems: 'flex-start',
  },
  devicePill: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  devicePillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  devicePillOrange: {
    backgroundColor: '#FFF7ED',
  },
  devicePillTextOrange: {
    color: '#FF5A0A',
    fontSize: 11,
    fontWeight: '600',
  },
  devicePillTemp: {
    backgroundColor: '#EFF6FF',
  },
  devicePillTextBlue: {
    color: '#3B82F6',
    fontSize: 11,
    fontWeight: '600',
  },
  devicePillGreen: {
    backgroundColor: '#ECFDF5',
  },
  devicePillTextGreen: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
  },
  devicePillGray: {
    backgroundColor: '#F3F4F6',
  },
  devicePillTextGray: {
    color: '#717784',
    fontSize: 11,
    fontWeight: '600',
  },
  activityContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    padding: 24,
    ...shadows.card,
  },
  activityLoading: {
    paddingVertical: 28,
  },
  activityState: {
    paddingVertical: 22,
    paddingHorizontal: 12,
  },
  activityList: {
    gap: 14,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  activityIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityCopy: {
    flex: 1,
    minWidth: 0,
  },
  activityDescription: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: '#17191D',
  },
  activityMeta: {
    marginTop: 3,
    fontSize: 11,
    color: '#717784',
    textTransform: 'capitalize',
  },
  activitySeverityPill: {
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  activitySeverityText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});
