/**
 * CASAHOST Owner Mobile — Scene Form Screen (Create & Edit)
 *
 * Pixel-perfect implementation based on:
 * `design-reference v2/create scene plat.png`
 *
 * Backend Truth:
 * - Create: POST /api/owner/scenes
 * - Edit: PUT /api/owner/scenes/{id} (with version optimistic locking)
 * - Load: GET /api/owner/scenes/{id}
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  AirVent,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BedDouble,
  Blinds,
  CheckCircle2,
  ChevronRight,
  CircleMinus,
  CirclePlus,
  Clock,
  Coffee,
  Heart,
  LampCeiling,
  Lightbulb,
  Lock,
  Menu,
  Minus,
  Moon,
  Music2,
  Plus,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Tv,
  Utensils,
  Wind,
  X,
  Zap,
  LayoutGrid,
} from 'lucide-react-native';

import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerRooms } from '../../hooks/useRooms';
import { useOwnerDevices } from '../../hooks/useDevices';
import { useCreateScene, useOwnerScene, useUpdateScene } from '../../hooks/useScenes';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { RootStackParamList } from '../../navigation/types';
import { CasaBottomNavigation, CasaErrorState, CasaSkeleton, CasaToggle, shadows } from '../../design-system';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';
import { CreateSceneRequest, SceneActionRequest, UpdateSceneRequest } from '../../types/scene';
import { OwnerDeviceDto } from '../../types/device';

type SceneCreateRoute = RouteProp<RootStackParamList, 'SceneCreate'>;
type SceneEditRoute = RouteProp<RootStackParamList, 'SceneEdit'>;
type Navigation = NativeStackNavigationProp<RootStackParamList>;

export type DeviceCategoryTab = 'ALL' | 'LIGHT' | 'CLIMATE' | 'SHADE' | 'SECURITY';

export function getDeviceMeta(device: OwnerDeviceDto | { deviceType?: string }): {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  iconBg: string;
  iconColor: string;
} {
  const type = (device.deviceType || '').toUpperCase();
  if (type.includes('LIGHT')) {
    return { icon: Lightbulb, iconBg: '#FFFBEB', iconColor: '#F59E0B' };
  }
  if (
    type.includes('AIR') ||
    type.includes('HVAC') ||
    type.includes('AC') ||
    type.includes('CLIMATE') ||
    type.includes('THERMOSTAT')
  ) {
    return { icon: AirVent, iconBg: '#EFF6FF', iconColor: '#2563EB' };
  }
  if (type.includes('CURTAIN') || type.includes('BLIND') || type.includes('SHADE')) {
    return { icon: Blinds, iconBg: '#F3E8FF', iconColor: '#9333EA' };
  }
  if (type.includes('LOCK') || type.includes('DOOR') || type.includes('SECURITY')) {
    return { icon: Lock, iconBg: '#ECFDF5', iconColor: '#059669' };
  }
  return { icon: Sliders, iconBg: '#F3F4F6', iconColor: '#4B5563' };
}

export function getActionMeta(action: { capabilityCode?: string; deviceType?: string }): {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  iconColor: string;
  badgeBg: string;
} {
  const code = (action.capabilityCode || '').toUpperCase();
  const type = (action.deviceType || '').toUpperCase();
  if (
    type.includes('CURTAIN') ||
    type.includes('BLIND') ||
    code.includes('POSITION') ||
    code.includes('OPEN') ||
    code.includes('CLOSE')
  ) {
    return { icon: Blinds, iconColor: '#10B981', badgeBg: '#ECFDF5' };
  }
  if (type.includes('LIGHT') || code.includes('BRIGHTNESS') || code.includes('LIGHT')) {
    return { icon: Lightbulb, iconColor: '#F59E0B', badgeBg: '#FFF7ED' };
  }
  if (
    type.includes('AIR') ||
    type.includes('HVAC') ||
    type.includes('AC') ||
    code.includes('TEMPERATURE') ||
    code.includes('FAN') ||
    code.includes('COOL') ||
    code.includes('HEAT')
  ) {
    return { icon: AirVent, iconColor: '#3B82F6', badgeBg: '#EFF6FF' };
  }
  if (type.includes('LOCK') || code.includes('LOCK') || code.includes('ARM')) {
    return { icon: Lock, iconColor: '#059669', badgeBg: '#ECFDF5' };
  }
  return { icon: Sparkles, iconColor: '#8B5CF6', badgeBg: '#F5F3FF' };
}

export function getActionTitle(action: {
  capabilityCode?: string;
  deviceDisplayName?: string;
  parameters?: Record<string, unknown>;
}): string {
  const code = (action.capabilityCode || '').toUpperCase();
  const params = action.parameters || {};
  if (code === 'OPEN') return 'Open Curtains';
  if (code === 'CLOSE') return 'Close Curtains';
  if (code === 'SET_POSITION') return `Set Curtain to ${params.position ?? params.value ?? 100}%`;
  if (code === 'SET_ON' || code === 'TURN_ON') return 'Turn On Lights';
  if (code === 'SET_OFF' || code === 'TURN_OFF') return 'Turn Off Lights';
  if (code === 'SET_BRIGHTNESS') return `Set Lights to ${params.brightness ?? params.value ?? 100}%`;
  if (code === 'SET_TEMPERATURE')
    return `Set AC to ${params.temperature ?? params.targetTemperature ?? 22}°C`;
  if (code === 'SET_MODE') return `Set AC to ${params.mode ?? 'Cool'} Mode`;
  if (code === 'COOL') return 'Set AC to Cool Mode';
  if (code === 'HEAT') return 'Set AC to Heat Mode';
  if (code === 'FAN') return 'Set AC to Fan Mode';
  if (code === 'LOCK') return 'Lock Door';
  if (code === 'UNLOCK') return 'Unlock Door';
  if (code === 'ARM_AWAY') return 'Arm System Away';
  if (code === 'DISARM') return 'Disarm System';
  if (action.deviceDisplayName) return action.deviceDisplayName;
  return code.replace('_', ' ');
}

export function getActionSubtitle(
  action: { capabilityCode?: string; parameters?: Record<string, unknown> },
  roomName?: string
): string {
  const parts: string[] = [];
  if (roomName) parts.push(roomName);

  const code = (action.capabilityCode || '').toUpperCase();
  const params = action.parameters || {};

  if (params.targetTemperature ?? params.temperature) {
    parts.push(`${params.targetTemperature ?? params.temperature}°C`);
  }
  if (params.brightness !== undefined) {
    parts.push(`${params.brightness}% Brightness`);
  }
  if (params.position !== undefined) {
    parts.push(`${params.position}% Position`);
  }
  if (params.mode) {
    parts.push(String(params.mode).toUpperCase());
  }
  if (code === 'TURN_ON') {
    parts.push('Power On');
  } else if (code === 'TURN_OFF') {
    parts.push('Power Off');
  } else if (code === 'LOCK') {
    parts.push('Secured');
  } else if (code === 'UNLOCK') {
    parts.push('Unlocked');
  }

  if (parts.length === 0) return 'Configured Action';
  return parts.join(' · ');
}

interface ActionDraftItem {
  id: string;
  deviceId: number;
  deviceDisplayName: string;
  roomName?: string;
  deviceType?: string;
  capabilityCode: string;
  parameters: Record<string, unknown>;
  executionOrder: number;
  enabled: boolean;
}

const AVAILABLE_ICONS = [
  { key: 'moon', label: 'Night', icon: Moon },
  { key: 'sun', label: 'Day', icon: Sun },
  { key: 'coffee', label: 'Morning', icon: Coffee },
  { key: 'bed', label: 'Sleep', icon: BedDouble },
  { key: 'movie', label: 'Cinema', icon: Tv },
  { key: 'music', label: 'Music', icon: Music2 },
  { key: 'wind', label: 'Climate', icon: Wind },
  { key: 'light', label: 'Lights', icon: LampCeiling },
  { key: 'sparkles', label: 'Magic', icon: Sparkles },
  { key: 'shield', label: 'Security', icon: ShieldCheck },
  { key: 'lock', label: 'Lock', icon: Lock },
  { key: 'utensils', label: 'Dinner', icon: Utensils },
];

const PRESET_TAGS = ['Evening Routines', 'Morning', 'Relaxation', 'Entertainment', 'Security', 'Energy Saving'];

export const SceneFormScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const route = useRoute<SceneCreateRoute | SceneEditRoute>();
  const { showFeedback } = useCommandFeedback();

  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties } = useOwnerProperties();
  const propertyId =
    route.params?.propertyId ?? resolveEffectivePropertyId(selectedPropertyId, properties) ?? null;

  const isEdit = 'sceneId' in (route.params ?? {});
  const sceneId = isEdit ? (route.params as { sceneId: number }).sceneId : null;

  const detail = useOwnerScene(propertyId, sceneId);
  const rooms = useOwnerRooms(propertyId);
  const devices = useOwnerDevices();

  const createMutation = useCreateScene(propertyId);
  const updateMutation = useUpdateScene(propertyId);

  // Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconKey, setIconKey] = useState('moon');
  const [selectedTag, setSelectedTag] = useState('Evening Routines');
  const [active, setActive] = useState(true);
  const [actions, setActions] = useState<ActionDraftItem[]>([]);
  const [dirty, setDirty] = useState(false);

  // Add Action Sheet State
  const [addActionModalOpen, setAddActionModalOpen] = useState(false);
  const [deviceCategoryTab, setDeviceCategoryTab] = useState<DeviceCategoryTab>('ALL');
  const [selectedDeviceForAction, setSelectedDeviceForAction] = useState<number | null>(null);
  const [selectedCapability, setSelectedCapability] = useState('TURN_OFF');
  const [actionValue, setActionValue] = useState('ON');
  const [actionNumberVal, setActionNumberVal] = useState(22);

  const hydrated = useRef(false);
  const saved = useRef(false);
  const lastVersion = useRef<number | undefined>(undefined);

  const roomMap = useMemo(() => {
    const map = new Map<number, string>();
    rooms.data?.forEach((r) => map.set(r.id, r.name));
    return map;
  }, [rooms.data]);

  const selectedDevice = useMemo(() => {
    return (devices.data ?? []).find((d) => d.id === selectedDeviceForAction) ?? null;
  }, [devices.data, selectedDeviceForAction]);

  const filteredDevices = useMemo(() => {
    const list = devices.data ?? [];
    if (deviceCategoryTab === 'ALL') return list;
    if (deviceCategoryTab === 'LIGHT') {
      return list.filter((d) => (d.deviceType || '').toUpperCase().includes('LIGHT'));
    }
    if (deviceCategoryTab === 'CLIMATE') {
      return list.filter((d) => {
        const t = (d.deviceType || '').toUpperCase();
        return (
          t.includes('AIR') ||
          t.includes('HVAC') ||
          t.includes('AC') ||
          t.includes('CLIMATE') ||
          t.includes('THERMOSTAT')
        );
      });
    }
    if (deviceCategoryTab === 'SHADE') {
      return list.filter((d) => {
        const t = (d.deviceType || '').toUpperCase();
        return t.includes('CURTAIN') || t.includes('BLIND') || t.includes('SHADE');
      });
    }
    if (deviceCategoryTab === 'SECURITY') {
      return list.filter((d) => {
        const t = (d.deviceType || '').toUpperCase();
        return (
          t.includes('LOCK') ||
          t.includes('DOOR') ||
          t.includes('SECURITY') ||
          t.includes('CAMERA')
        );
      });
    }
    return list;
  }, [devices.data, deviceCategoryTab]);

  // Hydrate in Edit Mode
  useEffect(() => {
    if (!isEdit || !detail.data) return;
    if (!hydrated.current) {
      setName(detail.data.name || '');
      setDescription(detail.data.description || '');
      setIconKey(detail.data.iconKey || 'moon');
      setActive(detail.data.active ?? true);
      lastVersion.current = detail.data.version;

      if (detail.data.actions && detail.data.actions.length > 0) {
        const mapped: ActionDraftItem[] = detail.data.actions.map((act) => {
          const dev = devices.data?.find((d) => d.id === act.deviceId);
          const rName = dev?.roomId ? roomMap.get(dev.roomId) : undefined;
          return {
            id: `action-${act.id}`,
            deviceId: act.deviceId,
            deviceDisplayName: act.deviceDisplayName || dev?.displayName || `Device ${act.deviceId}`,
            roomName: rName,
            deviceType: act.deviceType || dev?.deviceType,
            capabilityCode: act.capabilityCode,
            parameters: (act.parameters as Record<string, unknown>) || {},
            executionOrder: act.executionOrder,
            enabled: act.enabled ?? true,
          };
        });
        setActions(mapped.sort((a, b) => a.executionOrder - b.executionOrder));
      }
      hydrated.current = true;
    }
  }, [detail.data, devices.data, isEdit, roomMap]);

  // Prevent accidental navigation with unsaved changes
  useEffect(() => {
    return navigation.addListener('beforeRemove', (event) => {
      if (!dirty || saved.current) return;
      event.preventDefault();
      Alert.alert('Discard changes?', 'You have unsaved changes that will be lost.', [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            saved.current = true;
            navigation.dispatch(event.data.action);
          },
        },
      ]);
    });
  }, [dirty, navigation]);

  const handleAddAction = () => {
    if (!selectedDeviceForAction) return;
    const dev = devices.data?.find((d) => d.id === selectedDeviceForAction);
    if (!dev) return;

    const rName = dev.roomId ? roomMap.get(dev.roomId) : undefined;
    let cap = selectedCapability;
    let params: Record<string, unknown> = {};

    if (cap === 'SET_TEMPERATURE') {
      params = { temperature: actionNumberVal };
    } else if (cap === 'SET_BRIGHTNESS') {
      params = { brightness: actionNumberVal };
    } else if (cap === 'SET_POSITION') {
      params = { position: actionNumberVal };
    } else if (cap === 'COOL' || cap === 'HEAT') {
      cap = 'SET_MODE';
      params = { mode: selectedCapability.toUpperCase() };
    } else if (cap === 'SET_MODE') {
      params = { mode: (actionValue || 'COOL').toUpperCase() };
    } else if (cap === 'SET_ON' || cap === 'TURN_ON') {
      cap = 'TURN_ON';
      params = {};
    } else if (cap === 'SET_OFF' || cap === 'TURN_OFF') {
      cap = 'TURN_OFF';
      params = {};
    } else if (cap === 'LOCK' || cap === 'UNLOCK' || cap === 'OPEN' || cap === 'CLOSE') {
      params = {};
    } else {
      params = actionValue ? { value: actionValue } : {};
    }

    const newAction: ActionDraftItem = {
      id: `action-${Date.now()}`,
      deviceId: dev.id,
      deviceDisplayName: dev.displayName || dev.deviceKey,
      roomName: rName,
      deviceType: dev.deviceType,
      capabilityCode: cap,
      parameters: params,
      executionOrder: actions.length + 1,
      enabled: true,
    };

    setActions((prev) => [...prev, newAction]);
    setDirty(true);
    setAddActionModalOpen(false);
    setSelectedDeviceForAction(null);
  };

  const handleRemoveAction = (id: string) => {
    setActions((prev) =>
      prev
        .filter((a) => a.id !== id)
        .map((a, idx) => ({ ...a, executionOrder: idx + 1 }))
    );
    setDirty(true);
  };

  const handleMoveAction = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= actions.length) return;

    const newActions = [...actions];
    const temp = newActions[index];
    newActions[index] = newActions[targetIdx];
    newActions[targetIdx] = temp;

    // re-assign execution orders
    const reordered = newActions.map((a, idx) => ({ ...a, executionOrder: idx + 1 }));
    setActions(reordered);
    setDirty(true);
  };

  const handleToggleAction = (id: string, val: boolean) => {
    setActions((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: val } : a)));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Name Required', 'Please provide a name for this scene.');
      return;
    }
    if (!propertyId) {
      Alert.alert('Property Required', 'Please select a valid property.');
      return;
    }

    const actionRequests: SceneActionRequest[] = actions.map((a) => {
      let cap = a.capabilityCode;
      let params: Record<string, unknown> = {};
      const rawParams = a.parameters || {};

      if (cap === 'SET_ON') cap = 'TURN_ON';
      if (cap === 'SET_OFF') cap = 'TURN_OFF';

      if (cap === 'COOL' || cap === 'HEAT') {
        cap = 'SET_MODE';
        params = { mode: a.capabilityCode.toUpperCase() };
      } else if (
        cap === 'TURN_ON' ||
        cap === 'TURN_OFF' ||
        cap === 'LOCK' ||
        cap === 'UNLOCK' ||
        cap === 'OPEN' ||
        cap === 'CLOSE'
      ) {
        params = {};
      } else if (cap === 'SET_BRIGHTNESS') {
        const num = Number(rawParams.brightness ?? rawParams.value ?? 100);
        params = { brightness: isNaN(num) ? 100 : Math.min(100, Math.max(0, num)) };
      } else if (cap === 'SET_POSITION') {
        const num = Number(rawParams.position ?? rawParams.value ?? 100);
        params = { position: isNaN(num) ? 100 : Math.min(100, Math.max(0, num)) };
      } else if (cap === 'SET_TEMPERATURE') {
        const num = Number(rawParams.temperature ?? rawParams.targetTemperature ?? rawParams.value ?? 22);
        params = { temperature: isNaN(num) ? 22 : Math.min(30, Math.max(16, num)) };
      } else if (cap === 'SET_MODE') {
        params = { mode: String(rawParams.mode ?? 'COOL').toUpperCase() };
      } else if (cap === 'SET_FAN_SPEED') {
        params = { fanSpeed: String(rawParams.fanSpeed ?? 'AUTO').toUpperCase() };
      } else {
        params = rawParams;
      }

      return {
        deviceId: a.deviceId,
        capabilityCode: cap,
        parameters: params,
        executionOrder: a.executionOrder,
        enabled: a.enabled,
      };
    });

    try {
      if (isEdit && sceneId != null) {
        const payload: UpdateSceneRequest = {
          propertyId,
          name: name.trim(),
          description: description.trim() || null,
          iconKey,
          active,
          version: lastVersion.current ?? 0,
          actions: actionRequests,
        };
        await updateMutation.mutateAsync({ sceneId, request: payload });
        saved.current = true;
        showFeedback({
          type: 'success',
          title: 'Scene Updated',
          subtitle: `"${name}" was saved successfully.`,
        });
      } else {
        const payload: CreateSceneRequest = {
          propertyId,
          name: name.trim(),
          description: description.trim() || null,
          iconKey,
          active,
          actions: actionRequests,
        };
        await createMutation.mutateAsync(payload);
        saved.current = true;
        showFeedback({
          type: 'success',
          title: 'Scene Created',
          subtitle: `"${name}" is ready to run.`,
        });
      }
      navigation.goBack();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not save scene definition.';
      showFeedback({
        type: 'error',
        title: 'Save Failed',
        subtitle: msg,
      });
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  const SelectedIconComponent = useMemo(() => {
    const found = AVAILABLE_ICONS.find((i) => i.key === iconKey);
    return found ? found.icon : Moon;
  }, [iconKey]);

  if (isEdit && detail.isLoading) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 20, paddingHorizontal: 20 }]}>
        <CasaSkeleton height={50} borderRadius={16} />
        <View style={{ height: 16 }} />
        <CasaSkeleton height={200} borderRadius={24} />
        <View style={{ height: 16 }} />
        <CasaSkeleton height={280} borderRadius={24} />
      </View>
    );
  }

  if (isEdit && detail.isError) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backCircleBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <ArrowLeft size={20} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.navTitle} numberOfLines={1}>
            Edit Scene
          </Text>
          <View style={{ width: 42 }} />
        </View>
        <CasaErrorState
          title="Could Not Load Scene"
          message={detail.error?.message || 'We could not load this scene definition.'}
          onRetry={() => void detail.refetch()}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* 1. TOP APP BAR — Exact match to AutomationFormScreen */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backCircleBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <ArrowLeft size={20} color="#111827" />
        </TouchableOpacity>

        <Text style={styles.navTitle} numberOfLines={1}>
          {isEdit ? 'Edit Scene' : 'Create Scene'}
        </Text>

        <TouchableOpacity
          onPress={() => void handleSave()}
          disabled={isSaving}
          style={[styles.savePill, isSaving && styles.savePillDisabled]}
          accessibilityRole="button"
          accessibilityLabel="Save Scene"
          testID="scene-save"
        >
          {isSaving ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.savePillText}>Save</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 2. MAIN SCROLLABLE CONTENT */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* SECTION 1: Scene Name */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Scene Name</Text>
          <View style={styles.cardContainer}>
            <View style={styles.nameRow}>
              <View style={styles.sunBadge}>
                <SelectedIconComponent size={22} color="#FF5A0A" />
              </View>
              <TextInput
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  setDirty(true);
                }}
                placeholder="e.g. Good Night, Relax, Movie Time"
                placeholderTextColor="#9CA3AF"
                style={styles.nameInput}
                maxLength={50}
                testID="scene-name"
              />
              {name.length > 0 ? (
                <TouchableOpacity
                  onPress={() => {
                    setName('');
                    setDirty(true);
                  }}
                  style={styles.clearBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear scene name"
                >
                  <X size={14} color="#6B7280" />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>

        {/* SECTION 2: Icon & Style */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Icon & Style</Text>
          <View style={styles.cardContainer}>
            <Text style={styles.fieldSectionLabel}>Choose Scene Icon</Text>
            <View style={styles.iconSelectionGrid}>
              {AVAILABLE_ICONS.map((item) => {
                const isSelected = iconKey === item.key;
                const IconComp = item.icon;
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => {
                      setIconKey(item.key);
                      setDirty(true);
                    }}
                    style={[styles.iconChipCard, isSelected && styles.iconChipCardSelected]}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                  >
                    <IconComp size={20} color={isSelected ? '#FF5A0A' : '#4B5563'} />
                    <Text style={[styles.iconChipLabel, isSelected && styles.iconChipLabelSelected]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.cardInnerDivider} />

            <Text style={styles.fieldSectionLabel}>Description (optional)</Text>
            <TextInput
              value={description}
              onChangeText={(text) => {
                setDescription(text);
                setDirty(true);
              }}
              placeholder="What atmosphere does this scene create?"
              placeholderTextColor="#9CA3AF"
              multiline
              numberOfLines={2}
              style={styles.descriptionInput}
            />

            <View style={styles.cardInnerDivider} />

            <Text style={styles.fieldSectionLabel}>Category Tag</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagsRow}>
              {PRESET_TAGS.map((tag) => {
                const isSelected = selectedTag === tag;
                return (
                  <TouchableOpacity
                    key={tag}
                    onPress={() => {
                      setSelectedTag(tag);
                      setDirty(true);
                    }}
                    style={[styles.tagChip, isSelected && styles.tagChipActive]}
                  >
                    <Text style={[styles.tagChipText, isSelected && styles.tagChipTextActive]}>{tag}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>

        {/* SECTION 3: Then Do This (Exact match to AutomationFormScreen) */}
        <View style={styles.sectionWrap}>
          <View style={styles.sectionHeadingRow}>
            <Text style={styles.sectionHeading}>Then Do This</Text>
            {actions.length > 0 && (
              <View style={styles.actionCountPill}>
                <Text style={styles.actionCountText}>
                  {actions.length} {actions.length === 1 ? 'Action' : 'Actions'}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.actionsCardContainer}>
            {actions.length === 0 ? (
              <View style={styles.emptyActionsRow}>
                <Sparkles size={22} color="#9CA3AF" />
                <Text style={styles.emptyActionsText}>
                  No actions added yet. Tap "+ Add Action" below to configure devices.
                </Text>
              </View>
            ) : (
              actions.map((act, index) => {
                const meta = getActionMeta(act);
                const IconComponent = meta.icon;
                const title = act.deviceDisplayName;
                const subtitle = `${getActionTitle(act)} · ${getActionSubtitle(act, act.roomName)}`;

                return (
                  <View
                    key={act.id}
                    style={[
                      styles.actionRow,
                      index < actions.length - 1 && styles.actionDivider,
                    ]}
                  >
                    <View style={styles.dragHandleWrap}>
                      <Menu size={18} color="#9CA3AF" />
                    </View>

                    <View style={[styles.actionIconBadge, { backgroundColor: meta.badgeBg }]}>
                      <IconComponent size={22} color={meta.iconColor} />
                    </View>

                    <View style={styles.actionInfo}>
                      <Text style={styles.cardRowTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      <Text style={styles.cardRowSubtitle} numberOfLines={1}>
                        {subtitle}
                      </Text>
                    </View>

                    <View style={styles.actionRowControls}>
                      {actions.length > 1 && (
                        <View style={styles.miniReorderWrap}>
                          {index > 0 && (
                            <TouchableOpacity
                              onPress={() => handleMoveAction(index, 'up')}
                              style={styles.miniArrowBtn}
                              accessibilityLabel="Move Up"
                            >
                              <ArrowUp size={12} color="#6B7280" />
                            </TouchableOpacity>
                          )}
                          {index < actions.length - 1 && (
                            <TouchableOpacity
                              onPress={() => handleMoveAction(index, 'down')}
                              style={styles.miniArrowBtn}
                              accessibilityLabel="Move Down"
                            >
                              <ArrowDown size={12} color="#6B7280" />
                            </TouchableOpacity>
                          )}
                        </View>
                      )}

                      <TouchableOpacity
                        onPress={() => handleRemoveAction(act.id)}
                        style={styles.minusBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel={`Remove ${act.deviceDisplayName}`}
                      >
                        <CircleMinus size={20} color="#9CA3AF" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* Dashed Add Action button matching AutomationFormScreen */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              setDeviceCategoryTab('ALL');
              setSelectedDeviceForAction(null);
              setAddActionModalOpen(true);
            }}
            style={styles.dashedButton}
            accessibilityRole="button"
            accessibilityLabel="Add Action"
            testID="scene-add-action"
          >
            <CirclePlus size={18} color="#6B7280" />
            <Text style={styles.dashedButtonText}>+ Add Action</Text>
          </TouchableOpacity>
        </View>

        {/* SECTION 4: Additional Settings (Exact match to AutomationFormScreen) */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Additional Settings</Text>
          <View style={styles.settingsCardContainer}>
            <View style={styles.settingRowItem}>
              <View style={[styles.settingIconBadge, { backgroundColor: '#FFF4ED' }]}>
                <Sparkles size={22} color="#FF5A0A" />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>Active Scene</Text>
                <Text style={styles.cardRowSubtitle}>Enable for manual execution and automations</Text>
              </View>
              <CasaToggle
                value={active}
                onValueChange={(val) => {
                  setActive(val);
                  setDirty(true);
                }}
                accessibilityLabel="Toggle Scene active status"
              />
            </View>
          </View>
        </View>
      </ScrollView>

      {/* 3. ADD ACTION MODAL — Flagship matching AutomationFormScreen */}
      <Modal
        visible={addActionModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddActionModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheetContainer, { maxHeight: '90%' }]}>
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetEyebrow}>THEN DO THIS</Text>
                <Text style={styles.sheetTitle}>Configure Action</Text>
                <Text style={styles.sheetSubtitle}>
                  Filter by category, select a device, and tune its target state.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setAddActionModalOpen(false)}
                style={styles.closeButton}
                accessibilityLabel="Close Action Configurator"
              >
                <X size={20} color="#111827" />
              </TouchableOpacity>
            </View>

            {/* Category Filter Tabs */}
            <View style={styles.categoryTabsWrap}>
              {[
                { key: 'ALL', label: 'All', icon: LayoutGrid },
                { key: 'LIGHT', label: 'Lights', icon: Lightbulb },
                { key: 'CLIMATE', label: 'Climate', icon: AirVent },
                { key: 'SHADE', label: 'Shades', icon: Blinds },
                { key: 'SECURITY', label: 'Security', icon: ShieldCheck },
              ].map((tab) => {
                const isActive = deviceCategoryTab === tab.key;
                const TabIcon = tab.icon;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    activeOpacity={0.7}
                    onPress={() => setDeviceCategoryTab(tab.key as DeviceCategoryTab)}
                    style={[styles.categoryTabItem, isActive && styles.categoryTabItemActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                  >
                    <TabIcon size={14} color={isActive ? '#FFFFFF' : '#4B5563'} />
                    <Text
                      style={[styles.categoryTabText, isActive && styles.categoryTabTextActive]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
              {/* Step 1: Device Picker */}
              <View style={styles.sectionHeaderBetween}>
                <Text style={styles.fieldSectionLabel}>Select Target Device</Text>
                <Text style={styles.sectionSubCount}>
                  {filteredDevices.length} available
                </Text>
              </View>

              {filteredDevices.length === 0 ? (
                <View style={styles.emptyDeviceNotice}>
                  <Text style={styles.emptyDeviceNoticeText}>
                    No devices found in this category on this property.
                  </Text>
                </View>
              ) : (
                filteredDevices.map((d) => {
                  const isSelected = selectedDeviceForAction === d.id;
                  const devMeta = getDeviceMeta(d);
                  const IconComp = devMeta.icon;
                  const roomN = d.roomId ? roomMap.get(d.roomId) : undefined;
                  const subtitle = roomN ? `${roomN} · Online` : 'Configured · Online';

                  return (
                    <TouchableOpacity
                      key={d.id}
                      activeOpacity={0.8}
                      onPress={() => {
                        setSelectedDeviceForAction(d.id);
                        const dt = (d.deviceType || '').toUpperCase();
                        if (dt.includes('LIGHT')) {
                          setSelectedCapability('TURN_ON');
                          setActionValue('ON');
                          setActionNumberVal(80);
                        } else if (
                          dt.includes('AIR') ||
                          dt.includes('HVAC') ||
                          dt.includes('AC') ||
                          dt.includes('CLIMATE')
                        ) {
                          setSelectedCapability('SET_TEMPERATURE');
                          setActionNumberVal(22);
                        } else if (
                          dt.includes('CURTAIN') ||
                          dt.includes('BLIND') ||
                          dt.includes('SHADE')
                        ) {
                          setSelectedCapability('CLOSE');
                          setActionNumberVal(0);
                        } else if (dt.includes('LOCK')) {
                          setSelectedCapability('LOCK');
                          setActionValue('LOCKED');
                        } else {
                          setSelectedCapability('TURN_ON');
                          setActionValue('ON');
                        }
                      }}
                      style={[
                        styles.flagshipSelectCard,
                        isSelected && styles.flagshipSelectCardSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                    >
                      <View
                        style={[
                          styles.flagshipCardIconBadge,
                          { backgroundColor: devMeta.iconBg },
                        ]}
                      >
                        <IconComp size={22} color={devMeta.iconColor} />
                      </View>
                      <View style={styles.flagshipCardTextCol}>
                        <Text style={styles.flagshipCardTitle} numberOfLines={1}>
                          {d.displayName}
                        </Text>
                        <Text style={styles.flagshipCardSubtitle}>{subtitle}</Text>
                      </View>
                      <View
                        style={[
                          styles.radioCircle,
                          isSelected && styles.radioCircleSelected,
                        ]}
                      >
                        {isSelected && <View style={styles.radioDot} />}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}

              {/* Step 2 & 3: Device-Tailored Action Controls */}
              {selectedDevice && (
                <>
                  {/* Category-Tailored Action Selector */}
                  <View style={[styles.sectionHeaderBetween, { marginTop: 14 }]}>
                    <Text style={styles.fieldSectionLabel}>Target Action</Text>
                  </View>

                  {(() => {
                    const devType = (selectedDevice.deviceType || '').toUpperCase();
                    const isLight = devType.includes('LIGHT');
                    const isAc =
                      devType.includes('AIR') ||
                      devType.includes('HVAC') ||
                      devType.includes('AC') ||
                      devType.includes('CLIMATE');
                    const isCurtain =
                      devType.includes('CURTAIN') ||
                      devType.includes('BLIND') ||
                      devType.includes('SHADE');
                    const isLock =
                      devType.includes('LOCK') ||
                      devType.includes('DOOR') ||
                      devType.includes('SECURITY');

                    let availableActions: { code: string; label: string }[] = [];
                    if (isLight) {
                      availableActions = [
                        { code: 'TURN_ON', label: 'Turn On' },
                        { code: 'TURN_OFF', label: 'Turn Off' },
                        { code: 'SET_BRIGHTNESS', label: 'Set Brightness' },
                      ];
                    } else if (isAc) {
                      availableActions = [
                        { code: 'SET_TEMPERATURE', label: 'Set Temp' },
                        { code: 'COOL', label: 'Cool Mode' },
                        { code: 'HEAT', label: 'Heat Mode' },
                        { code: 'TURN_OFF', label: 'Turn Off' },
                      ];
                    } else if (isCurtain) {
                      availableActions = [
                        { code: 'CLOSE', label: 'Close Curtains' },
                        { code: 'OPEN', label: 'Open Curtains' },
                        { code: 'SET_POSITION', label: 'Set Position' },
                      ];
                    } else if (isLock) {
                      availableActions = [
                        { code: 'LOCK', label: 'Lock Door' },
                        { code: 'UNLOCK', label: 'Unlock Door' },
                      ];
                    } else {
                      availableActions = [
                        { code: 'TURN_ON', label: 'Turn On' },
                        { code: 'TURN_OFF', label: 'Turn Off' },
                      ];
                    }

                    return (
                      <View style={styles.optionGrid}>
                        {availableActions.map((item) => {
                          const isSelected = selectedCapability === item.code;
                          return (
                            <TouchableOpacity
                              key={item.code}
                              onPress={() => setSelectedCapability(item.code)}
                              style={[styles.chipPill, isSelected && styles.chipPillActive]}
                            >
                              <Text
                                style={[
                                  styles.chipPillText,
                                  isSelected && styles.chipPillTextActive,
                                ]}
                              >
                                {item.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    );
                  })()}

                  {/* Target Value / Stepper / Presets */}
                  {(selectedCapability === 'SET_BRIGHTNESS' ||
                    selectedCapability === 'SET_TEMPERATURE' ||
                    selectedCapability === 'SET_POSITION') && (
                    <>
                      <View style={[styles.sectionHeaderBetween, { marginTop: 14 }]}>
                        <Text style={styles.fieldSectionLabel}>
                          {selectedCapability === 'SET_TEMPERATURE'
                            ? 'Target Temperature'
                            : selectedCapability === 'SET_BRIGHTNESS'
                            ? 'Brightness Level'
                            : 'Curtain Position'}
                        </Text>
                      </View>

                      <View style={styles.stepperContainer}>
                        <TouchableOpacity
                          onPress={() =>
                            setActionNumberVal((v) =>
                              selectedCapability === 'SET_TEMPERATURE'
                                ? Math.max(16, v - 1)
                                : Math.max(0, v - 5)
                            )
                          }
                          style={styles.stepBtn}
                          accessibilityLabel="Decrease value"
                        >
                          <Minus size={18} color="#111827" />
                        </TouchableOpacity>

                        <Text style={styles.stepperValText}>
                          {actionNumberVal}
                          {selectedCapability === 'SET_TEMPERATURE' ? '°C' : '%'}
                        </Text>

                        <TouchableOpacity
                          onPress={() =>
                            setActionNumberVal((v) =>
                              selectedCapability === 'SET_TEMPERATURE'
                                ? Math.min(30, v + 1)
                                : Math.min(100, v + 5)
                            )
                          }
                          style={styles.stepBtn}
                          accessibilityLabel="Increase value"
                        >
                          <Plus size={18} color="#111827" />
                        </TouchableOpacity>
                      </View>

                      {/* Quick Presets */}
                      <View style={styles.presetsRow}>
                        {(selectedCapability === 'SET_TEMPERATURE'
                          ? [
                              { label: '18°C', val: 18 },
                              { label: '20°C', val: 20 },
                              { label: '22°C', val: 22 },
                              { label: '24°C', val: 24 },
                              { label: '26°C', val: 26 },
                            ]
                          : selectedCapability === 'SET_BRIGHTNESS'
                          ? [
                              { label: '25%', val: 25 },
                              { label: '50%', val: 50 },
                              { label: '75%', val: 75 },
                              { label: '100%', val: 100 },
                            ]
                          : [
                              { label: '0% (Closed)', val: 0 },
                              { label: '25%', val: 25 },
                              { label: '50%', val: 50 },
                              { label: '75%', val: 75 },
                              { label: '100% (Open)', val: 100 },
                            ]
                        ).map((preset) => {
                          const isActive = actionNumberVal === preset.val;
                          return (
                            <TouchableOpacity
                              key={preset.label}
                              onPress={() => setActionNumberVal(preset.val)}
                              style={[styles.presetPill, isActive && styles.presetPillActive]}
                            >
                              <Text
                                style={[
                                  styles.presetPillText,
                                  isActive && styles.presetPillTextActive,
                                ]}
                              >
                                {preset.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </>
                  )}

                  {/* Enum State Choices for Power & Locks */}
                  {(selectedCapability === 'TURN_ON' ||
                    selectedCapability === 'TURN_OFF' ||
                    selectedCapability === 'LOCK' ||
                    selectedCapability === 'UNLOCK' ||
                    selectedCapability === 'OPEN' ||
                    selectedCapability === 'CLOSE') && (
                    <View style={[styles.enumChoicesRow, { marginTop: 14 }]}>
                      {selectedCapability.includes('LOCK') ? (
                        <>
                          <TouchableOpacity
                            onPress={() => setSelectedCapability('LOCK')}
                            style={[
                              styles.enumChoiceCard,
                              selectedCapability === 'LOCK' && styles.enumChoiceCardActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.enumChoiceText,
                                selectedCapability === 'LOCK' && styles.enumChoiceTextActive,
                              ]}
                            >
                              Locked (Secure)
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setSelectedCapability('UNLOCK')}
                            style={[
                              styles.enumChoiceCard,
                              selectedCapability === 'UNLOCK' && styles.enumChoiceCardActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.enumChoiceText,
                                selectedCapability === 'UNLOCK' && styles.enumChoiceTextActive,
                              ]}
                            >
                              Unlocked
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : selectedCapability === 'OPEN' || selectedCapability === 'CLOSE' ? (
                        <>
                          <TouchableOpacity
                            onPress={() => setSelectedCapability('OPEN')}
                            style={[
                              styles.enumChoiceCard,
                              selectedCapability === 'OPEN' && styles.enumChoiceCardActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.enumChoiceText,
                                selectedCapability === 'OPEN' && styles.enumChoiceTextActive,
                              ]}
                            >
                              Open (100%)
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setSelectedCapability('CLOSE')}
                            style={[
                              styles.enumChoiceCard,
                              selectedCapability === 'CLOSE' && styles.enumChoiceCardActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.enumChoiceText,
                                selectedCapability === 'CLOSE' && styles.enumChoiceTextActive,
                              ]}
                            >
                              Closed (0%)
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <>
                          <TouchableOpacity
                            onPress={() => setSelectedCapability('TURN_ON')}
                            style={[
                              styles.enumChoiceCard,
                              selectedCapability === 'TURN_ON' && styles.enumChoiceCardActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.enumChoiceText,
                                selectedCapability === 'TURN_ON' && styles.enumChoiceTextActive,
                              ]}
                            >
                              Power On
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setSelectedCapability('TURN_OFF')}
                            style={[
                              styles.enumChoiceCard,
                              selectedCapability === 'TURN_OFF' && styles.enumChoiceCardActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.enumChoiceText,
                                selectedCapability === 'TURN_OFF' && styles.enumChoiceTextActive,
                              ]}
                            >
                              Power Off
                            </Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  )}

                  {/* Live Action Blueprint Container */}
                  {(() => {
                    const previewMeta = getActionMeta({
                      capabilityCode: selectedCapability,
                      deviceType: selectedDevice.deviceType,
                    });
                    const PreviewIcon = previewMeta.icon;
                    const roomN = selectedDevice.roomId ? roomMap.get(selectedDevice.roomId) : undefined;
                    const previewTitle = selectedDevice.displayName;
                    const previewSubtitle = `${roomN ? `${roomN} · ` : ''}${getActionTitle({
                      capabilityCode: selectedCapability,
                      parameters:
                        selectedCapability === 'SET_TEMPERATURE'
                          ? { targetTemperature: actionNumberVal }
                          : selectedCapability === 'SET_BRIGHTNESS'
                          ? { brightness: actionNumberVal }
                          : selectedCapability === 'SET_POSITION'
                          ? { position: actionNumberVal }
                          : {},
                    })}`;

                    return (
                      <View style={styles.liveBlueprintContainer}>
                        <View style={styles.blueprintDivider} />
                        <View style={styles.blueprintHeaderRow}>
                          <Sparkles size={14} color="#FF5A0A" />
                          <Text style={styles.blueprintHeaderText}>LIVE ACTION BLUEPRINT</Text>
                        </View>
                        <View style={styles.blueprintCardItem}>
                          <View
                            style={[
                              styles.blueprintIconBadge,
                              { backgroundColor: previewMeta.badgeBg },
                            ]}
                          >
                            <PreviewIcon size={18} color={previewMeta.iconColor} />
                          </View>
                          <View style={styles.blueprintTextCol}>
                            <Text style={styles.blueprintActionTitle} numberOfLines={1}>
                              {previewTitle}
                            </Text>
                            <Text style={styles.blueprintActionSub} numberOfLines={1}>
                              {previewSubtitle}
                            </Text>
                          </View>
                        </View>
                      </View>
                    );
                  })()}

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={handleAddAction}
                    style={styles.primaryApplyBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Add to Scene"
                  >
                    <Text style={styles.primaryApplyBtnText}>Add Action to Scene</Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 4. FLOATING BOTTOM NAVIGATION */}
      <CasaBottomNavigation
        activeKey="Automations"
        onSelect={(key) =>
          navigation.navigate('Main', {
            screen: key as 'Home' | 'Rooms' | 'Automations' | 'Profile',
          })
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },

  // 1. TOP APP BAR
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: '#F8F9FA',
  },
  backCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  navTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
    flex: 1,
    marginHorizontal: 12,
  },
  savePill: {
    height: 38,
    paddingHorizontal: 22,
    borderRadius: 19,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  savePillDisabled: {
    opacity: 0.5,
  },
  savePillText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // 2. MAIN SCROLLABLE CONTENT
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 120,
  },
  sectionWrap: {
    marginBottom: 24,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 10,
    marginLeft: 2,
  },
  actionCountPill: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  actionCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },

  // CARDS
  cardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    ...shadows.card,
  },
  actionsCardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    overflow: 'hidden',
    ...shadows.card,
  },
  settingsCardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    overflow: 'hidden',
    paddingVertical: 4,
    ...shadows.card,
  },

  // SECTION 1: NAME ROW
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sunBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  nameInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: '#111827',
    paddingVertical: 6,
  },
  clearBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },

  // SECTION 2: ICON & DESCRIPTION
  fieldSectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },
  iconSelectionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconChipCard: {
    flexBasis: '22%',
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#F9FAFB',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
  },
  iconChipCardSelected: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  iconChipLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 4,
  },
  iconChipLabelSelected: {
    color: '#FF5A0A',
    fontWeight: '700',
  },
  cardInnerDivider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 14,
  },
  descriptionInput: {
    minHeight: 56,
    fontSize: 14,
    color: '#111827',
    paddingVertical: 6,
    lineHeight: 20,
  },
  tagsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  tagChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  tagChipActive: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FED7AA',
  },
  tagChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  tagChipTextActive: {
    color: '#EA580C',
    fontWeight: '700',
  },

  // SECTION 3: ACTION ROWS
  emptyActionsRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 8,
  },
  emptyActionsText: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  actionDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  dragHandleWrap: {
    marginRight: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  actionInfo: {
    flex: 1,
    marginRight: 8,
  },
  cardRowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  cardRowSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },
  actionRowControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniReorderWrap: {
    flexDirection: 'column',
    gap: 2,
  },
  miniArrowBtn: {
    padding: 3,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
  },
  minusBtn: {
    padding: 4,
    marginLeft: 2,
  },
  dashedButton: {
    marginTop: 10,
    height: 52,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    borderStyle: 'dashed',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dashedButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B5563',
  },

  // SECTION 4: SETTINGS ROWS
  settingRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  settingIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  settingTextCol: {
    flex: 1,
  },

  // MODAL / SHEET STYLES
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
    ...shadows.modal,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sheetEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF5A0A',
    letterSpacing: 1.1,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  sheetSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 3,
    lineHeight: 18,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  sheetList: {
    width: '100%',
    paddingBottom: 24,
  },
  flagshipSelectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    marginBottom: 8,
    ...shadows.subtle,
  },
  flagshipSelectCardSelected: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFDFB',
  },
  flagshipCardIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  flagshipCardTextCol: {
    flex: 1,
    marginRight: 8,
  },
  flagshipCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  flagshipCardSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: '#FF5A0A',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FF5A0A',
  },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipPill: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
  },
  chipPillActive: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  chipPillText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#4B5563',
  },
  chipPillTextActive: {
    color: '#FF5A0A',
    fontWeight: '700',
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    paddingVertical: 12,
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  stepperValText: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
    minWidth: 64,
    textAlign: 'center',
  },
  enumChoicesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  enumChoiceCard: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#F9FAFB',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    alignItems: 'center',
  },
  enumChoiceCardActive: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  enumChoiceText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B5563',
  },
  enumChoiceTextActive: {
    color: '#FF5A0A',
    fontWeight: '800',
  },
  primaryApplyBtn: {
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
    ...shadows.subtle,
  },
  primaryApplyBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // CATEGORY TABS
  categoryTabsWrap: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    padding: 4,
    borderRadius: 16,
    marginBottom: 14,
  },
  categoryTabItem: {
    flex: 1,
    minHeight: 36,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  categoryTabItemActive: {
    backgroundColor: '#FF5A0A',
  },
  categoryTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  categoryTabTextActive: {
    color: '#FFFFFF',
  },

  // SECTION HEADERS & NOTICES
  sectionHeaderBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionSubCount: {
    fontSize: 12,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  emptyDeviceNotice: {
    padding: 24,
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
  },
  emptyDeviceNoticeText: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
  },

  // PRESETS
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  presetPill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  presetPillActive: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  presetPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  presetPillTextActive: {
    color: '#FF5A0A',
    fontWeight: '700',
  },

  // LIVE BLUEPRINT
  liveBlueprintContainer: {
    marginTop: 14,
    paddingTop: 10,
  },
  blueprintDivider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginBottom: 10,
  },
  blueprintHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  blueprintHeaderText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF5A0A',
    letterSpacing: 0.8,
  },
  blueprintCardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  blueprintIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  blueprintTextCol: {
    flex: 1,
  },
  blueprintActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  blueprintActionSub: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
});
