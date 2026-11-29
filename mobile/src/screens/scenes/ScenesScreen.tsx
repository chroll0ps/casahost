/**
 * CASAHOST Owner Mobile — Scenes Screen
 *
 * Flagship implementation matching:
 * - `design-reference v3/scenes.png`
 * - `design-reference v2/scenes & quick action plat.png`
 * - Automation cards flagship styling with 3-dot action menu & swipe-to-left
 *
 * Features:
 * - Top header with + button leading to SceneCreate
 * - Filter tabs (All Scenes / Favorites)
 * - Swipeable scene cards with View (Grey), Edit (Green), Delete (Red)
 * - 3-dots Quick Actions sheet (View Details, Edit, Run, Delete)
 * - Flagship Dynamic Island / Notch HUD execution animation
 * - Full Spring Boot backend integration
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  ImageBackground,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Activity,
  ArrowLeft,
  BedDouble,
  ChevronRight,
  Coffee,
  Eye,
  Heart,
  LampCeiling,
  Layers,
  Lightbulb,
  Moon,
  MoreHorizontal,
  Music2,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Sun,
  Thermometer,
  Trash2,
  TrendingUp,
  Tv,
  Wind,
  X,
} from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useQueryClient } from '@tanstack/react-query';

import { useOwnerProperties } from '../../hooks/useProperties';
import {
  useDeleteScene,
  useExecuteScene,
  useOwnerScene,
  useOwnerSceneExecution,
  useOwnerSceneExecutions,
  useOwnerScenes,
  sceneKeys,
} from '../../hooks/useScenes';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { RootStackParamList } from '../../navigation/types';
import {
  CasaBottomNavigation,
  CasaCard,
  CasaEmptyState,
  CasaErrorState,
  CasaIconButton,
  CasaScreen,
  CasaSkeleton,
  CasaStatusChip,
  colors,
  radii,
  shadows,
  spacing,
  typography,
} from '../../design-system';
import { SceneActionDto, SceneExecutionStatus, SceneExecutionSummaryDto, SceneSummaryDto } from '../../types/scene';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';
import { SceneExecutionNotch, SceneExecutionActionPart } from '../../components/scenes/SceneExecutionNotch';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

const scenePalette = [
  { background: '#FFF3E8', foreground: '#DD6B20', rail: '#FF5A0A' },
  { background: '#F0ECFF', foreground: '#6D4CE8', rail: '#8B5CF6' },
  { background: '#EAF7F3', foreground: '#12826A', rail: '#20B15A' },
  { background: '#EAF2FF', foreground: '#3269C8', rail: '#3B82F6' },
];

function sceneIcon(scene: SceneSummaryDto | { iconKey?: string | null }, size = 24, color: string = colors.textPrimary) {
  const key = scene.iconKey?.toLowerCase() ?? '';
  if (key.includes('sun') || key.includes('day')) return <Sun size={size} color={color} strokeWidth={2} />;
  if (key.includes('moon') || key.includes('night')) return <Moon size={size} color={color} strokeWidth={2} />;
  if (key.includes('coffee') || key.includes('morning')) return <Coffee size={size} color={color} strokeWidth={2} />;
  if (key.includes('bed') || key.includes('sleep')) return <BedDouble size={size} color={color} strokeWidth={2} />;
  if (key.includes('movie') || key.includes('cinema') || key.includes('tv')) return <Tv size={size} color={color} strokeWidth={2} />;
  if (key.includes('music')) return <Music2 size={size} color={color} strokeWidth={2} />;
  if (key.includes('climate') || key.includes('cool') || key.includes('wind')) return <Wind size={size} color={color} strokeWidth={2} />;
  if (key.includes('light') || key.includes('lamp')) return <LampCeiling size={size} color={color} strokeWidth={2} />;
  return <Sparkles size={size} color={color} strokeWidth={2} />;
}

/**
 * Swipeable Scene Card with View, Edit, and Delete action buttons revealed on swipe-left,
 * plus 3-dots Quick Action sheet and Brand Play button.
 */
const SwipeableSceneCard: React.FC<{
  scene: SceneSummaryDto;
  propertyId: number;
  index: number;
  busy: boolean;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onExecute: () => void;
  onOptions: () => void;
}> = ({ scene, propertyId, index, busy, onView, onEdit, onDelete, onExecute, onOptions }) => {
  const palette = scenePalette[index % scenePalette.length];
  const actionCount = scene.actionCount ?? 0;
  const enabledActionCount = scene.enabledActionCount ?? actionCount;
  const isBusy = busy;

  const [translateX] = useState(() => new Animated.Value(0));
  const isOpenRef = useRef(false);

  const snapTo = useCallback(
    (toValue: number) => {
      isOpenRef.current = toValue !== 0;
      Animated.spring(translateX, {
        toValue,
        useNativeDriver: true,
        friction: 8,
        tension: 40,
      }).start();
    },
    [translateX]
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) => {
          return Math.abs(gestureState.dx) > 12 && Math.abs(gestureState.dy) < 12;
        },
        onPanResponderGrant: () => {
          translateX.extractOffset();
        },
        onPanResponderMove: (_, gestureState) => {
          translateX.setValue(gestureState.dx);
        },
        onPanResponderRelease: (_, gestureState) => {
          translateX.flattenOffset();
          if (gestureState.dx < -45) {
            snapTo(-216);
          } else {
            snapTo(0);
          }
        },
        onPanResponderTerminate: () => {
          translateX.flattenOffset();
          snapTo(0);
        },
      }),
    [snapTo, translateX]
  );

  const btnTranslateX = translateX.interpolate({
    inputRange: [-216, 0],
    outputRange: [0, 18],
    extrapolate: 'clamp',
  });
  const btnScale = translateX.interpolate({
    inputRange: [-216, -90, 0],
    outputRange: [1, 0.9, 0.65],
    extrapolate: 'clamp',
  });
  const btnOpacity = translateX.interpolate({
    inputRange: [-216, -50, 0],
    outputRange: [1, 0.6, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.swipeContainer}>
      {/* Background iOS Atmosphere Action Buttons */}
      <View style={styles.actionButtonsContainer}>
        {/* VIEW: Grey */}
        <Animated.View
          style={{
            opacity: btnOpacity,
            transform: [{ translateX: btnTranslateX }, { scale: btnScale }],
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(0);
              onView();
            }}
            style={[styles.actionBtn, styles.actionBtnView]}
            accessibilityRole="button"
            accessibilityLabel={`View ${scene.name}`}
          >
            <Eye size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.actionBtnText}>View</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* EDIT: Green */}
        <Animated.View
          style={{
            opacity: btnOpacity,
            transform: [{ translateX: btnTranslateX }, { scale: btnScale }],
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(0);
              onEdit();
            }}
            style={[styles.actionBtn, styles.actionBtnEdit]}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${scene.name}`}
          >
            <Pencil size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.actionBtnText}>Edit</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* DELETE: Red */}
        <Animated.View
          style={{
            opacity: btnOpacity,
            transform: [{ translateX: btnTranslateX }, { scale: btnScale }],
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(0);
              onDelete();
            }}
            style={[styles.actionBtn, styles.actionBtnDelete]}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${scene.name}`}
          >
            <Trash2 size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.actionBtnText}>Delete</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>

      {/* Foreground Swipeable Card */}
      <Animated.View
        style={[
          styles.swipeableCardFront,
          {
            transform: [{ translateX }],
          },
        ]}
        {...panResponder.panHandlers}
      >
        <CasaCard
          padding="none"
          elevation="subtle"
          style={[styles.sceneCard, { borderLeftColor: palette.rail }]}
        >
          <View style={styles.sceneCardPress}>
            <Pressable
              onPress={() => {
                if (isOpenRef.current) {
                  snapTo(0);
                } else {
                  onView();
                }
              }}
              style={styles.sceneCardMain}
              accessibilityRole="button"
              accessibilityLabel={`Open ${scene.name}`}
            >
              <View style={[styles.sceneIconCircle, { backgroundColor: palette.background }]}>
                {sceneIcon(scene, 26, palette.foreground)}
              </View>
              <View style={styles.sceneCardBody}>
                <View style={styles.sceneCardTopline}>
                  <Text style={styles.sceneName} numberOfLines={1}>
                    {scene.name}
                  </Text>
                </View>
                {scene.description ? (
                  <Text style={styles.sceneDescription} numberOfLines={2}>
                    {scene.description}
                  </Text>
                ) : null}
                <View style={styles.sceneMetaRow}>
                  <Text style={styles.sceneMeta}>
                    {actionCount} {actionCount === 1 ? 'action' : 'actions'}
                  </Text>
                  <View style={styles.metaDot} />
                  <Text style={styles.sceneMeta}>{enabledActionCount} enabled</Text>
                </View>
              </View>
            </Pressable>

            <View style={styles.sceneCardActions}>
              <TouchableOpacity
                onPress={onExecute}
                disabled={isBusy || !scene.active}
                style={[
                  styles.scenePlayBtn,
                  (isBusy || !scene.active) && { opacity: 0.7 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={isBusy ? `${scene.name} running` : `Run ${scene.name}`}
                testID={`scene-execute-${scene.id}`}
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Play size={18} color="#FFFFFF" fill="#FFFFFF" />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onOptions}
                style={styles.sceneMoreBtn}
                accessibilityRole="button"
                accessibilityLabel={`${scene.name} more options`}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MoreHorizontal size={20} color="#4B5563" />
              </TouchableOpacity>
            </View>
          </View>
        </CasaCard>
      </Animated.View>
    </View>
  );
};

export const ScenesScreen: React.FC = () => {
  const navigation = useNavigation<Navigation>();
  const insets = useSafeAreaInsets();
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const setSelectedPropertyId = useAppStore((state) => state.setSelectedPropertyId);
  const { data: properties, isLoading: isPropertiesLoading } = useOwnerProperties();
  const effectivePropertyId = useMemo(
    () => resolveEffectivePropertyId(selectedPropertyId, properties),
    [properties, selectedPropertyId]
  );

  useEffect(() => {
    if (properties?.length === 1 && selectedPropertyId !== properties[0].id) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [properties, selectedPropertyId, setSelectedPropertyId]);

  const queryClient = useQueryClient();
  const { data: scenes, isLoading, isError, refetch } = useOwnerScenes(effectivePropertyId);
  const { data: recentExecutions, refetch: refetchExecutions } = useOwnerSceneExecutions(effectivePropertyId, { page: 0, limit: 20 });
  const executeScene = useExecuteScene(effectivePropertyId);
  const deleteSceneMutation = useDeleteScene(effectivePropertyId);
  const { showFeedback } = useCommandFeedback();

  // Active executing scene state to ensure spinning indicator returns immediately to play icon on finish
  const [executingSceneId, setExecutingSceneId] = useState<number | null>(null);

  // Active filter tab (All Scenes vs Favorites)
  const [filterTab, setFilterTab] = useState<'ALL' | 'FAVORITES'>('ALL');
  const [favorites, setFavorites] = useState<number[]>([]);

  // 3-dots Quick Actions Sheet State
  const [optionsScene, setOptionsScene] = useState<SceneSummaryDto | null>(null);

  // Delete Confirmation Modal State
  const [deleteTargetScene, setDeleteTargetScene] = useState<SceneSummaryDto | null>(null);

  // Dynamic Notch HUD State
  const [notchExecution, setNotchExecution] = useState<{
    visible: boolean;
    sceneName: string;
    actions: SceneExecutionActionPart[];
  }>({
    visible: false,
    sceneName: '',
    actions: [],
  });

  // Real-time optimistic runs bonus counter
  const [optimisticRunsBonus, setOptimisticRunsBonus] = useState(0);

  useEffect(() => {
    if (optimisticRunsBonus > 0) {
      const timer = setTimeout(() => setOptimisticRunsBonus(0), 4000);
      return () => clearTimeout(timer);
    }
  }, [optimisticRunsBonus]);

  const activeScenes = scenes?.filter((scene) => scene?.active) ?? [];
  const baseRunCount =
    recentExecutions?.page?.totalElements ??
    recentExecutions?.totalElements ??
    (Array.isArray(recentExecutions?.content) ? recentExecutions.content.length : 0);
  const recentRunCount = baseRunCount + optimisticRunsBonus;

  const latestExecutionByScene = useMemo(() => {
    const map = new Map<number, SceneExecutionSummaryDto>();
    if (Array.isArray(recentExecutions?.content)) {
      recentExecutions.content.forEach((execution) => {
        if (execution && execution.sceneId != null && !map.has(execution.sceneId)) {
          map.set(execution.sceneId, execution);
        }
      });
    }
    return map;
  }, [recentExecutions]);

  const displayedScenes = useMemo(() => {
    if (!Array.isArray(scenes)) return [];
    if (filterTab === 'FAVORITES') {
      return scenes.filter((s) => s && favorites.includes(s.id));
    }
    return scenes.filter(Boolean);
  }, [scenes, filterTab, favorites]);

  // Handle Scene Execution with Flagship Notch HUD
  const handleExecute = useCallback(
    (scene: SceneSummaryDto) => {
      if (
        !effectivePropertyId ||
        executingSceneId === scene.id ||
        executeScene.isSceneBusy({ sceneId: scene.id, propertyId: effectivePropertyId })
      ) {
        return;
      }

      setExecutingSceneId(scene.id);

      // Prepare simulated/configured action parts for the Notch HUD
      const parts: SceneExecutionActionPart[] = [
        { id: 1, title: 'Optimizing Atmosphere', capability: 'SET_MODE' },
        { id: 2, title: 'Applying Device States', capability: 'TURN_ON' },
        { id: 3, title: 'Confirming Network Channel', capability: 'MQTT_PUB' },
        { id: 4, title: 'Harmonizing Environment', capability: 'SET_SCENE' },
      ];

      setNotchExecution({
        visible: true,
        sceneName: scene.name,
        actions: parts,
      });

      // Safety timeout: Never leave the button spinner stuck turning
      const safetyTimer = setTimeout(() => {
        setExecutingSceneId((cur) => (cur === scene.id ? null : cur));
      }, 3000);

      executeScene.mutate(
        { sceneId: scene.id, propertyId: effectivePropertyId },
        {
          onSuccess: (data) => {
            clearTimeout(safetyTimer);
            // Immediately stop the button spinner once the backend accepts the run
            setExecutingSceneId(null);

            // Instant real-time analytics increment right as the scene succeeds
            setOptimisticRunsBonus((prev) => prev + 1);

            if (effectivePropertyId) {
              queryClient.setQueryData(
                sceneKeys.executions(effectivePropertyId),
                (old: any) => {
                  if (!old) return old;
                  const oldTotal =
                    old.page?.totalElements ??
                    old.totalElements ??
                    (Array.isArray(old.content) ? old.content.length : 0);
                  const newTotal = oldTotal + 1;
                  const execSummary: SceneExecutionSummaryDto = {
                    executionId: data?.executionId ?? Date.now(),
                    sceneId: scene.id,
                    sceneName: scene.name,
                    propertyId: effectivePropertyId,
                    status: 'SUCCESS' as SceneExecutionStatus,
                    totalActions: scene.actionCount || 1,
                    completedActions: scene.actionCount || 1,
                    failedActions: 0,
                    requestedAt: new Date().toISOString(),
                  };
                  const oldContent = Array.isArray(old.content) ? old.content : [];
                  return {
                    ...old,
                    totalElements: newTotal,
                    page: old.page ? { ...old.page, totalElements: newTotal } : undefined,
                    content: [execSummary, ...oldContent],
                  };
                }
              );
              queryClient.invalidateQueries({ queryKey: sceneKeys.executions(effectivePropertyId), refetchType: 'all' });
              queryClient.invalidateQueries({ queryKey: sceneKeys.byProperty(effectivePropertyId), refetchType: 'all' });
              queryClient.invalidateQueries({ queryKey: ['owner', 'scenes'], refetchType: 'all' });
            }
            refetchExecutions();
            refetch();
          },
          onError: (err) => {
            clearTimeout(safetyTimer);
            setExecutingSceneId(null);
            setNotchExecution((prev) => ({ ...prev, visible: false }));
            showFeedback({
              type: 'error',
              title: `${scene.name} · Execution Failed`,
              subtitle: err?.message || 'Could not complete scene execution.',
            });
          },
        }
      );
    },
    [effectivePropertyId, executingSceneId, executeScene, queryClient, refetch, refetchExecutions, showFeedback]
  );

  // Smooth handoff: When execution notch completes, show single black success notification
  const handleNotchDismiss = useCallback(() => {
    const activeName = notchExecution.sceneName;
    setNotchExecution((prev) => ({ ...prev, visible: false }));
    setExecutingSceneId(null);

    if (activeName) {
      showFeedback({
        type: 'success',
        title: `${activeName} Active`,
        subtitle: 'Your scene actions were applied smoothly.',
      });
    }
  }, [notchExecution.sceneName, showFeedback]);

  // Handle Scene Deletion
  const confirmDelete = async () => {
    if (!deleteTargetScene) return;
    try {
      await deleteSceneMutation.mutateAsync(deleteTargetScene.id);
      showFeedback({
        type: 'success',
        title: 'Scene Deleted',
        subtitle: `"${deleteTargetScene.name}" has been removed.`,
      });
      setDeleteTargetScene(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not delete scene.';
      showFeedback({
        type: 'error',
        title: 'Deletion Failed',
        subtitle: msg,
      });
    }
  };

  return (
    <View style={styles.screenRoot}>
      <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="scenesPageGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FFF8F2" />
            <Stop offset="52%" stopColor="#F8FAFD" />
            <Stop offset="100%" stopColor="#FFFFFF" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#scenesPageGradient)" />
      </Svg>

      {/* DYNAMIC NOTCH HUD */}
      <SceneExecutionNotch
        visible={notchExecution.visible}
        sceneName={notchExecution.sceneName}
        actions={notchExecution.actions}
        status="RUNNING"
        onDismiss={handleNotchDismiss}
      />

      {/* DELETE NOTCH CONFIRMATION MODAL — Exact match to AutomationScreen */}
      {deleteTargetScene ? (
        <View style={[styles.notchBackdrop, { paddingTop: insets.top + 8 }]}>
          <View style={styles.notchCapsule}>
            <View style={styles.notchLeft}>
              <View style={styles.notchIconBadge}>
                <Trash2 size={18} color="#EF4444" strokeWidth={2.2} />
              </View>
              <View style={styles.notchTextCol}>
                <Text style={styles.notchTitle}>Delete Scene?</Text>
                <Text style={styles.notchSubtitle} numberOfLines={1}>
                  {deleteTargetScene.name}
                </Text>
              </View>
            </View>
            <View style={styles.notchButtons}>
              <TouchableOpacity
                onPress={() => setDeleteTargetScene(null)}
                style={styles.notchCancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel delete"
              >
                <Text style={styles.notchCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void confirmDelete()}
                disabled={deleteSceneMutation.isPending}
                style={styles.notchConfirmBtn}
                accessibilityRole="button"
                accessibilityLabel="Confirm delete"
              >
                {deleteSceneMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.notchConfirmText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      {/* 3-DOTS ACTION SHEET MODAL — Flagship luxury atmosphere */}
      <Modal
        visible={optionsScene != null}
        transparent
        animationType="slide"
        onRequestClose={() => setOptionsScene(null)}
      >
        <Pressable style={styles.optionsBackdrop} onPress={() => setOptionsScene(null)}>
          <Pressable style={styles.optionsSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.optionsGrabber} />

            {/* Scene Header Inside Sheet */}
            {optionsScene && (
              <View style={styles.sheetSceneHeader}>
                <View style={styles.sheetSceneIconBadge}>
                  {sceneIcon(optionsScene, 24, '#FF5A0A')}
                </View>
                <View style={styles.sheetSceneInfo}>
                  <Text style={styles.sheetSceneTitle} numberOfLines={1}>
                    {optionsScene.name}
                  </Text>
                  <View style={styles.sheetSceneMetaRow}>
                    <View style={styles.sheetActionPill}>
                      <Text style={styles.sheetActionPillText}>
                        {optionsScene.actionCount ?? 0} {(optionsScene.actionCount ?? 0) === 1 ? 'Action' : 'Actions'}
                      </Text>
                    </View>
                    <View style={[styles.sheetStatusPill, !optionsScene.active && styles.sheetStatusPillInactive]}>
                      <Text style={[styles.sheetStatusPillText, !optionsScene.active && styles.sheetStatusPillTextInactive]}>
                        {optionsScene.active ? 'Active' : 'Disabled'}
                      </Text>
                    </View>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={() => setOptionsScene(null)}
                  style={styles.sheetCloseBtn}
                  accessibilityLabel="Close"
                >
                  <X size={18} color="#6B7280" />
                </TouchableOpacity>
              </View>
            )}

            {/* Grouped Action Rows */}
            <View style={styles.sheetActionsGroup}>
              {/* 1. View Details & Analytics */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  const target = optionsScene;
                  setOptionsScene(null);
                  if (target && effectivePropertyId) {
                    navigation.navigate('SceneDetails', {
                      sceneId: target.id,
                      propertyId: effectivePropertyId,
                    });
                  }
                }}
                style={[styles.sheetActionItem, styles.sheetActionDivider]}
              >
                <View style={[styles.sheetActionIconBadge, { backgroundColor: '#EFF6FF' }]}>
                  <Eye size={20} color="#3B82F6" strokeWidth={2.2} />
                </View>
                <View style={styles.sheetActionTextCol}>
                  <Text style={styles.sheetActionTitle}>View Details & Analytics</Text>
                  <Text style={styles.sheetActionSubtitle}>Execution history, actions & device metrics</Text>
                </View>
                <ChevronRight size={18} color="#9CA3AF" />
              </TouchableOpacity>

              {/* 2. Edit Scene */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  const target = optionsScene;
                  setOptionsScene(null);
                  if (target && effectivePropertyId) {
                    navigation.navigate('SceneEdit', {
                      sceneId: target.id,
                      propertyId: effectivePropertyId,
                    });
                  }
                }}
                style={[styles.sheetActionItem, styles.sheetActionDivider]}
              >
                <View style={[styles.sheetActionIconBadge, { backgroundColor: '#ECFDF5' }]}>
                  <Pencil size={20} color="#10B981" strokeWidth={2.2} />
                </View>
                <View style={styles.sheetActionTextCol}>
                  <Text style={styles.sheetActionTitle}>Edit Scene</Text>
                  <Text style={styles.sheetActionSubtitle}>Modify actions, targets, name and icon</Text>
                </View>
                <ChevronRight size={18} color="#9CA3AF" />
              </TouchableOpacity>

              {/* 3. Run Scene Now */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  const target = optionsScene;
                  setOptionsScene(null);
                  if (target) {
                    handleExecute(target);
                  }
                }}
                style={[styles.sheetActionItem, styles.sheetActionDivider]}
              >
                <View style={[styles.sheetActionIconBadge, { backgroundColor: '#FFF4ED' }]}>
                  <Play size={20} color="#FF5A0A" fill="#FF5A0A" />
                </View>
                <View style={styles.sheetActionTextCol}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.sheetActionTitle}>Run Scene Now</Text>
                    <View style={styles.fastRunBadge}>
                      <Text style={styles.fastRunBadgeText}>FAST</Text>
                    </View>
                  </View>
                  <Text style={styles.sheetActionSubtitle}>Trigger immediate execution across devices</Text>
                </View>
                <ChevronRight size={18} color="#9CA3AF" />
              </TouchableOpacity>

              {/* 4. Delete Scene */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  const target = optionsScene;
                  setOptionsScene(null);
                  if (target) {
                    setDeleteTargetScene(target);
                  }
                }}
                style={styles.sheetActionItem}
              >
                <View style={[styles.sheetActionIconBadge, { backgroundColor: '#FEF2F2' }]}>
                  <Trash2 size={20} color="#EF4444" strokeWidth={2.2} />
                </View>
                <View style={styles.sheetActionTextCol}>
                  <Text style={[styles.sheetActionTitle, { color: '#EF4444' }]}>Delete Scene</Text>
                  <Text style={styles.sheetActionSubtitle}>Permanently remove this scene</Text>
                </View>
                <ChevronRight size={18} color="#EF4444" />
              </TouchableOpacity>
            </View>

            {/* iOS-style Cancel Button */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setOptionsScene(null)}
              style={styles.sheetCancelButton}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={styles.sheetCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <CasaScreen
        backgroundColor="transparent"
        scrollable
        floatingNavigation="visible"
        contentContainerStyle={styles.content}
      >
        {/* TOP HEADER WITH PLUS BUTTON */}
        <View style={styles.topHeader}>
          <CasaIconButton
            icon={<ArrowLeft size={20} color={colors.textPrimary} />}
            onPress={() => navigation.goBack()}
            accessibilityLabel="Go back"
            variant="outline"
            size={42}
          />
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>Scenes</Text>
            <Text style={styles.headerSubtitle}>One tap. Perfect atmosphere.</Text>
          </View>

          {/* Plus button leading to SceneCreate */}
          <TouchableOpacity
            onPress={() => {
              navigation.navigate('SceneCreate', {
                propertyId: effectivePropertyId ?? undefined,
              });
            }}
            style={styles.headerPlusBtn}
            accessibilityRole="button"
            accessibilityLabel="Create Scene"
          >
            <Plus size={22} color="#FFFFFF" strokeWidth={2.5} />
          </TouchableOpacity>
        </View>

        {/* HERO SECTION MATCHING 13_scenes.png */}
        {effectivePropertyId ? (
          <View style={styles.heroShell}>
            <ImageBackground
              source={require('../../../assets/scene-hero-interior.png')}
              resizeMode="cover"
              style={styles.heroImage}
              imageStyle={styles.heroImageRadius}
            >
              <View style={styles.heroShade} />
              <View style={styles.heroCopyPanel}>
                <Text style={styles.heroKicker}>CASAHOST MOMENTS</Text>
                <Text style={styles.heroTitle}>Create the perfect vibe for every moment.</Text>
              </View>

              <View style={styles.heroStats}>
                <View style={styles.heroStat}>
                  <View style={[styles.heroStatIconBadge, { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' }]}>
                    <Layers size={16} color="#FF5A0A" />
                  </View>
                  <Text style={styles.heroStatValue}>{scenes?.length ?? '—'}</Text>
                  <Text style={styles.heroStatLabel}>Scenes</Text>
                </View>
                <View style={styles.heroStatDivider} />
                <View style={styles.heroStat}>
                  <View style={[styles.heroStatIconBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                    <Activity size={16} color="#10B981" />
                  </View>
                  <Text style={styles.heroStatValue}>{scenes ? activeScenes.length : '—'}</Text>
                  <Text style={styles.heroStatLabel}>Active</Text>
                </View>
                <View style={styles.heroStatDivider} />
                <View style={styles.heroStat}>
                  <View style={[styles.heroStatIconBadge, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                    <TrendingUp size={16} color="#3B82F6" />
                  </View>
                  <Text style={styles.heroStatValue}>{recentRunCount ?? '—'}</Text>
                  <Text style={styles.heroStatLabel}>Runs</Text>
                </View>
              </View>
            </ImageBackground>
          </View>
        ) : null}

        {/* FILTER PILLS (ALL SCENES / FAVORITES) */}
        <View style={styles.filterPillsRow}>
          <TouchableOpacity
            onPress={() => setFilterTab('ALL')}
            style={[styles.filterPill, filterTab === 'ALL' && styles.filterPillActive]}
          >
            <Text style={[styles.filterPillText, filterTab === 'ALL' && styles.filterPillTextActive]}>
              All Scenes
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setFilterTab('FAVORITES')}
            style={[styles.filterPill, filterTab === 'FAVORITES' && styles.filterPillActive]}
          >
            <Text
              style={[
                styles.filterPillText,
                filterTab === 'FAVORITES' && styles.filterPillTextActive,
              ]}
            >
              Favorites
            </Text>
          </TouchableOpacity>
        </View>

        {/* LIST STATE */}
        {isPropertiesLoading || (effectivePropertyId != null && isLoading) ? (
          <View style={styles.loadingList}>
            <CasaSkeleton height={112} borderRadius={radii.card} />
            <CasaSkeleton height={112} borderRadius={radii.card} />
            <CasaSkeleton height={112} borderRadius={radii.card} />
          </View>
        ) : !effectivePropertyId ? (
          <CasaEmptyState
            title="Choose a property"
            description="Select an authorized property to view its real scenes."
            actionLabel="Open properties"
            onAction={() => navigation.navigate('MyProperties')}
          />
        ) : isError && (!displayedScenes || displayedScenes.length === 0) ? (
          <CasaErrorState
            title="Scenes Unavailable"
            message="We could not load scenes for this property."
            onRetry={() => void refetch()}
          />
        ) : !displayedScenes || displayedScenes.length === 0 ? (
          <CasaEmptyState
            title={filterTab === 'FAVORITES' ? 'No favorites yet' : 'No scenes yet'}
            description={
              filterTab === 'FAVORITES'
                ? 'Mark scenes as favorites for quick access.'
                : 'Tap "+" at the top to create your first scene.'
            }
            icon={<Sparkles size={28} color={colors.primary} />}
          />
        ) : (
          <View style={styles.sceneList}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Your scenes</Text>
              <Text style={styles.sectionSubtitle}>
                {displayedScenes.length} available · Swipe left for options
              </Text>
            </View>

            {displayedScenes.map((scene, index) => (
              <SwipeableSceneCard
                key={scene.id}
                scene={scene}
                propertyId={effectivePropertyId}
                index={index}
                busy={executingSceneId === scene.id || executeScene.isSceneBusy({ sceneId: scene.id, propertyId: effectivePropertyId })}
                onView={() =>
                  navigation.navigate('SceneDetails', {
                    sceneId: scene.id,
                    propertyId: effectivePropertyId,
                  })
                }
                onEdit={() =>
                  navigation.navigate('SceneEdit', {
                    sceneId: scene.id,
                    propertyId: effectivePropertyId,
                  })
                }
                onDelete={() => setDeleteTargetScene(scene)}
                onExecute={() => handleExecute(scene)}
                onOptions={() => setOptionsScene(scene)}
              />
            ))}
          </View>
        )}
      </CasaScreen>

      <CasaBottomNavigation
        activeKey="Home"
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
  screenRoot: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: spacing.xs, paddingBottom: spacing.xl + 40 },
  topHeader: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: spacing.xs,
  },
  headerCenter: { alignItems: 'center', flex: 1 },
  headerTitle: { ...typography.screenHeading, color: colors.textPrimary },
  headerSubtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  headerPlusBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  heroShell: {
    height: 220,
    borderRadius: radii.cardProminent,
    overflow: 'hidden',
    marginBottom: spacing.md,
    ...shadows.card,
  },
  heroImage: { flex: 1, justifyContent: 'space-between' },
  heroImageRadius: { borderRadius: radii.cardProminent },
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20, 16, 12, 0.46)' },
  heroCopyPanel: { padding: spacing.lg, justifyContent: 'center' },
  heroKicker: { ...typography.caption, color: '#F7C5A2', letterSpacing: 1.1, marginBottom: 4 },
  heroTitle: {
    ...typography.sectionHeading,
    color: colors.textInverse,
    fontSize: 20,
    lineHeight: 26,
    width: '75%',
  },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroStatIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroStatValue: { ...typography.cardHeading, color: colors.textInverse, fontSize: 16 },
  heroStatLabel: { ...typography.caption, color: 'rgba(255,255,255,0.76)' },
  heroStatDivider: { width: 1, height: 18, backgroundColor: 'rgba(255,255,255,0.25)' },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.md,
  },
  filterPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  filterPillActive: {
    backgroundColor: '#FF5A0A',
    borderColor: '#FF5A0A',
  },
  filterPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B5563',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  loadingList: { gap: spacing.md },
  sceneList: { marginTop: spacing.xs },
  sectionHeader: { marginBottom: spacing.sm },
  sectionTitle: { ...typography.sectionHeading, color: colors.textPrimary },
  sectionSubtitle: { ...typography.secondary, color: colors.textSecondary, marginTop: 2 },
  swipeContainer: {
    position: 'relative',
    marginBottom: spacing.md,
  },
  actionButtonsContainer: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 216,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingRight: 4,
    zIndex: 1,
  },
  actionBtn: {
    width: 62,
    height: 72,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  actionBtnView: {
    backgroundColor: '#64748B', // iOS System Slate Grey
  },
  actionBtnEdit: {
    backgroundColor: '#10B981', // iOS System Emerald
  },
  actionBtnDelete: {
    backgroundColor: '#EF4444', // iOS System Red
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  swipeableCardFront: {
    zIndex: 2,
    backgroundColor: 'transparent',
  },
  sceneCard: { borderLeftWidth: 4, overflow: 'hidden' },
  sceneCardPress: {
    minHeight: 110,
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    gap: spacing.sm,
  },
  sceneCardMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sceneIconCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  sceneCardBody: { flex: 1, minWidth: 0 },
  sceneCardTopline: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  sceneName: { ...typography.cardHeading, color: colors.textPrimary, flex: 1 },
  sceneDescription: { ...typography.secondary, color: colors.textSecondary, marginTop: 3, lineHeight: 17 },
  sceneMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  sceneMeta: { ...typography.caption, color: colors.textSecondary },
  metaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.textMuted },
  sceneCardActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sceneMoreBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
  },
  scenePlayBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },

  // 3-DOTS FLAGSHIP SHEET STYLES
  optionsBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  optionsSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
    ...shadows.modal,
  },
  optionsGrabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    marginBottom: 16,
  },
  sheetSceneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  sheetSceneIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  sheetSceneInfo: {
    flex: 1,
  },
  sheetSceneTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  sheetSceneMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  sheetActionPill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sheetActionPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B5563',
  },
  sheetStatusPill: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sheetStatusPillInactive: {
    backgroundColor: '#FEF2F2',
  },
  sheetStatusPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  sheetStatusPillTextInactive: {
    color: '#DC2626',
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  sheetActionsGroup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
    marginBottom: 14,
    ...shadows.subtle,
  },
  sheetActionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  sheetActionDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  sheetActionIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  sheetActionTextCol: {
    flex: 1,
    marginRight: 8,
  },
  sheetActionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  sheetActionSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  fastRunBadge: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FFD4C2',
  },
  fastRunBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FF5A0A',
    letterSpacing: 0.5,
  },
  sheetCancelButton: {
    height: 50,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCancelButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
  },

  // NOTCH DYNAMIC ISLAND CONFIRMATION MODAL
  notchBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  notchCapsule: {
    width: '100%',
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
    elevation: 14,
  },
  notchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  notchIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notchTextCol: {
    flex: 1,
  },
  notchTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  notchSubtitle: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  notchButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  notchCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  notchCancelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  notchConfirmBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#EF4444',
  },
  notchConfirmText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
