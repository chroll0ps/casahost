/**
 * CASAHOST Owner Mobile — M5-R2 Automation Directory.
 *
 * This screen is a directory only. It reads the existing Rule APIs, presents
 * them as Automations, and uses the existing versioned PUT lifecycle contract
 * when the server permits the current owner to change enabled state.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  ImageBackground,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Eye,
  Leaf,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useQueryClient } from '@tanstack/react-query';
import { useOwnerProperties } from '../../hooks/useProperties';
import {
  automationKeys,
  useDeleteAutomation,
  useOwnerAutomationExecutions,
  useOwnerAutomations,
  useUpdateAutomation,
} from '../../hooks/useAutomations';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { AutomationComparisonOperator, AutomationSummaryDto } from '../../types/automation';
import {
  CasaCard,
  CasaEmptyState,
  CasaErrorState,
  CasaScreen,
  CasaSkeleton,
  CasaToggle,
  colors,
  radii,
  shadows,
  spacing,
  typography,
} from '../../design-system';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';

type Filter = 'ALL' | 'ACTIVE' | 'DISABLED';
type Navigation = NativeStackNavigationProp<RootStackParamList>;

const palette = [
  { background: '#FFF4ED', foreground: '#FF5A0A', rail: '#FF5A0A', glow: 'rgba(255, 90, 10, 0.12)', border: 'rgba(255, 90, 10, 0.25)' },
  { background: '#EEF2FF', foreground: '#4F46E5', rail: '#6366F1', glow: 'rgba(99, 102, 241, 0.12)', border: 'rgba(99, 102, 241, 0.25)' },
  { background: '#ECFDF5', foreground: '#059669', rail: '#10B981', glow: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.25)' },
  { background: '#FFFBEB', foreground: '#D97706', rail: '#F59E0B', glow: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.25)' },
  { background: '#F5F3FF', foreground: '#7C3AED', rail: '#8B5CF6', glow: 'rgba(139, 92, 246, 0.12)', border: 'rgba(139, 92, 246, 0.25)' },
];

function automationIcon(iconKey: string | null | undefined, size = 25, color: string = colors.textPrimary) {
  const key = iconKey?.toLowerCase() ?? '';
  if (key.includes('sun') || key.includes('morning') || key.includes('day')) return <Sun size={size} color={color} strokeWidth={2} />;
  if (key.includes('moon') || key.includes('night') || key.includes('sleep')) return <Moon size={size} color={color} strokeWidth={2} />;
  if (key.includes('eco') || key.includes('leaf')) return <Leaf size={size} color={color} strokeWidth={2} />;
  if (key.includes('security') || key.includes('alert')) return <ShieldCheck size={size} color={color} strokeWidth={2} />;
  if (key.includes('schedule') || key.includes('calendar')) return <CalendarDays size={size} color={color} strokeWidth={2} />;
  return <Zap size={size} color={color} strokeWidth={2} />;
}

/** Lightweight analytics artwork for the hero. The bars are derived from the
 * already-loaded directory metrics; there is no additional request or icon
 * composition in the hero. */
function AutomationHeroAnalytics({
  total,
  active,
  recentRuns,
}: {
  total: number | undefined;
  active: number | undefined;
  recentRuns: number | undefined;
}) {
  const values = [total, active, recentRuns];
  const knownValues = values.filter((value): value is number => value != null && Number.isFinite(value));
  const max = Math.max(1, ...knownValues);

  return (
    <View
      style={styles.heroAnalyticsVisual}
      testID="automation-hero-analytics"
      pointerEvents="none"
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Automation analytics"
    >
      <View style={styles.analyticsVisualGlow} />
      <View style={styles.analyticsVisualChart}>
        {values.map((value, index) => {
          const ratio = value == null || !Number.isFinite(value) ? null : Math.max(0.12, value / max);
          return (
            <View key={`automation-analytics-bar-${index}`} style={styles.analyticsVisualColumn}>
              <View
                style={[
                  styles.analyticsVisualBar,
                  ratio == null ? styles.analyticsVisualBarPlaceholder : { height: `${ratio * 100}%` },
                ]}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

function primitiveValue(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return primitiveValue(record.value ?? record.threshold ?? record.target);
  }
  return null;
}

function fieldLabel(field: string | null | undefined): string | null {
  if (!field) return null;
  const key = field.toLowerCase();
  if (key === 'temperature' || key === 'targettemperature') return 'temperature';
  if (key === 'humidity') return 'humidity';
  if (key === 'gas' || key === 'gaslevelpercent') return 'air quality';
  if (key === 'power') return 'power';
  if (key === 'state') return 'position';
  if (key === 'brightness') return 'brightness';
  return null;
}

function displayValue(field: string | null | undefined, value: unknown): string | null {
  const raw = primitiveValue(value);
  if (raw == null) return null;
  const key = field?.toLowerCase() ?? '';
  if (key.includes('temperature')) return `${raw}°C`;
  if (key === 'humidity' || key.includes('gas') || key.includes('brightness') || key === 'position') return `${raw}%`;
  return raw.replaceAll('_', ' ').toLowerCase().replace(/^./, (char) => char.toUpperCase());
}

function comparisonPhrase(operator: AutomationComparisonOperator | null | undefined): string | null {
  switch (operator) {
    case 'GT': return 'rises above';
    case 'GTE': return 'reaches';
    case 'LT': return 'falls below';
    case 'LTE': return 'drops to';
    case 'EQ': return 'is';
    case 'NEQ': return 'changes from';
    default: return null;
  }
}

export function triggerSummary(automation: AutomationSummaryDto): string {
  const source = automation.sourceDeviceName?.trim();
  const field = fieldLabel(automation.sourceField);
  const value = displayValue(automation.sourceField, automation.comparisonValue);
  if (!source || !field || !automation.triggerType) return 'Trigger details unavailable';

  if (automation.triggerType === 'TELEMETRY_THRESHOLD') {
    const phrase = comparisonPhrase(automation.comparisonOperator);
    return phrase && value ? `When ${field} in ${source} ${phrase} ${value}` : `When ${source} reports ${field}`;
  }

  if (field === 'power' && value) return `When ${source} turns ${value.toLowerCase()}`;
  if (field === 'position' && value) return `When ${source} position is ${value}`;
  return value ? `When ${source} ${field} is ${value}` : `When ${source} changes`;
}

export function linkedActionSummary(automation: AutomationSummaryDto): string {
  return automation.sceneName?.trim() ? `Runs ${automation.sceneName.trim()}` : 'Linked scene unavailable';
}

function executionLabel(status: string | undefined): string | null {
  if (!status) return null;
  if (status === 'SUCCESS') return 'Completed recently';
  if (status === 'FAILED') return 'Needs attention';
  if (status === 'SKIPPED') return 'Skipped recently';
  if (status === 'TRIGGERED' || status === 'CLAIMED') return 'Running recently';
  return null;
}

const SwipeableAutomationCard: React.FC<{
  automation: AutomationSummaryDto;
  index: number;
  latestStatus?: string;
  pending: boolean;
  onToggle: (enabled: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ automation, index, latestStatus, pending, onToggle, onView, onEdit, onDelete }) => {
  const tone = palette[index % palette.length];
  const execution = executionLabel(latestStatus);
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
      // PanResponder must be created once for this card and retains its
      // gesture callbacks; the stable memoized instance is intentional.
      // eslint-disable-next-line react-hooks/refs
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
            accessibilityLabel={`View ${automation.name}`}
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
            accessibilityLabel={`Edit ${automation.name}`}
          >
            <Pencil size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.actionBtnText}>Edit</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* DELETE: Premium Red */}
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
            accessibilityLabel={`Delete ${automation.name}`}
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
        <Pressable
          onPress={() => {
            if (isOpenRef.current) {
              snapTo(0);
            } else {
              onView();
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={`View ${automation.name}`}
        >
          <CasaCard
            padding="none"
            elevation="subtle"
            style={[
              styles.automationCard,
              { borderLeftColor: tone.rail },
              !automation.enabled && styles.automationCardDisabled,
            ]}
          >
            {/* Ambient Background Watermark */}
            <View pointerEvents="none" style={styles.cardWatermark}>
              <Zap size={86} color={tone.rail} strokeWidth={1} style={{ opacity: 0.04 }} />
            </View>

            <View style={styles.cardContentWrapper}>
              {/* TOP HEADER ROW: Flagship Layered Glowing Icon, Automation Name, CasaToggle */}
              <View style={styles.cardHeaderRow}>
                {/* Flagship Icon Aura with Concentric Glow Effect */}
                <View
                  style={[
                    styles.iconOuterAura,
                    {
                      backgroundColor: tone.glow,
                      borderColor: tone.border,
                    },
                  ]}
                >
                  <View style={[styles.iconInnerCircle, { backgroundColor: tone.background }]}>
                    {automationIcon(automation.iconKey, 23, tone.foreground)}
                  </View>
                </View>

                {/* Automation Name & Active State Badge */}
                <View style={styles.headerTextCol}>
                  <View style={styles.nameRow}>
                    <Text style={styles.automationName} numberOfLines={1}>
                      {automation.name}
                    </Text>
                    {automation.enabled ? (
                      <View style={[styles.activeLivePill, { backgroundColor: tone.glow, borderColor: tone.border }]}>
                        <View style={[styles.activeDot, { backgroundColor: tone.rail }]} />
                        <Text style={[styles.activeLiveText, { color: tone.foreground }]}>LIVE</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* Toggle on Top Right */}
                <View style={styles.toggleSlot}>
                  <CasaToggle
                    value={automation.enabled}
                    onValueChange={onToggle}
                    disabled={pending}
                    accessibilityLabel={`${automation.name} enabled`}
                    testID={`automation-toggle-${automation.id}`}
                  />
                </View>
              </View>

              {/* AUTOMATION PIPELINE (WHEN -> THEN WORKFLOW UX) */}
              <View style={styles.pipelineContainer}>
                {/* TRIGGER STAGE: WHEN */}
                <View style={styles.stageRow}>
                  <View style={styles.triggerBadge}>
                    <Zap size={11} color="#FF5A0A" strokeWidth={2.4} />
                    <Text style={styles.triggerBadgeText}>WHEN</Text>
                  </View>
                  <Text style={styles.triggerText} numberOfLines={2}>
                    {triggerSummary(automation)}
                  </Text>
                </View>

                {/* CONNECTING FLOW ARROW */}
                <View style={styles.flowConnector}>
                  <View style={styles.flowLine} />
                  <ArrowRight size={11} color="#94A3B8" strokeWidth={2.2} />
                </View>

                {/* ACTION STAGE: THEN */}
                <View style={styles.stageRow}>
                  <View style={[styles.actionBadge, { backgroundColor: tone.glow }]}>
                    <Sparkles size={11} color={tone.foreground} strokeWidth={2.4} />
                    <Text style={[styles.actionBadgeText, { color: tone.foreground }]}>THEN</Text>
                  </View>
                  <Text style={styles.actionText} numberOfLines={1}>
                    {linkedActionSummary(automation)}
                  </Text>
                </View>
              </View>

              {/* DIVIDER */}
              <View style={styles.cardDivider} />

              {/* FOOTER: Activity Status & Navigation Hint */}
              <View style={styles.cardFooter}>
                <View style={styles.activityRow}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: automation.enabled ? '#10B981' : '#9CA3AF' },
                    ]}
                  />
                  {execution ? (
                    <Text style={styles.activityText}>{execution}</Text>
                  ) : (
                    <Text style={styles.activityText}>
                      {automation.enabled ? 'Armed · Ready to trigger' : 'Disabled'}
                    </Text>
                  )}
                </View>

                <View style={styles.footerRight}>
                  {pending ? (
                    <ActivityIndicator size="small" color={colors.primary} style={styles.cardSpinner} />
                  ) : (
                    <ChevronRight size={17} color={colors.textMuted} strokeWidth={2} />
                  )}
                </View>
              </View>
            </View>
          </CasaCard>
        </Pressable>
      </Animated.View>
    </View>
  );
};

export const AutomationScreen: React.FC = () => {
  const navigation = useNavigation<Navigation>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties, isLoading: propertiesLoading } = useOwnerProperties();
  const effectivePropertyId = resolveEffectivePropertyId(selectedPropertyId, properties);
  const { data: automations, isLoading, isError, refetch } = useOwnerAutomations(effectivePropertyId);
  const { data: executions } = useOwnerAutomationExecutions(effectivePropertyId);
  const updateAutomation = useUpdateAutomation(effectivePropertyId);
  const deleteMutation = useDeleteAutomation(effectivePropertyId);
  const { showFeedback } = useCommandFeedback();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AutomationSummaryDto | null>(null);
  const previousPropertyId = useRef<number | null>(null);

  useEffect(() => {
    if (previousPropertyId.current !== null && previousPropertyId.current !== effectivePropertyId) {
      void queryClient.invalidateQueries({ queryKey: automationKeys.all });
    }
    previousPropertyId.current = effectivePropertyId;
  }, [effectivePropertyId, queryClient]);

  const latestExecutionByAutomation = useMemo(() => {
    const map = new Map<number, string>();
    executions?.content?.forEach((execution) => {
      if (!map.has(execution.ruleId)) map.set(execution.ruleId, execution.status);
    });
    return map;
  }, [executions]);

  const visibleAutomations = useMemo(() => {
    if (!automations) return [];
    if (filter === 'ACTIVE') return automations.filter((automation) => automation.enabled);
    if (filter === 'DISABLED') return automations.filter((automation) => !automation.enabled);
    return automations;
  }, [automations, filter]);

  const activeCount = automations?.filter((automation) => automation.enabled).length ?? 0;
  const disabledCount = automations?.filter((automation) => !automation.enabled).length ?? 0;
  const recentExecutionCount = executions?.page?.totalElements ?? executions?.totalElements;

  const handleToggle = (automation: AutomationSummaryDto, enabled: boolean) => {
    if (pendingId != null) return;
    setPendingId(automation.id);
    updateAutomation.mutateToggle(automation.id, enabled, {
      onSuccess: () => {
        setPendingId(null);
        showFeedback({
          type: 'success',
          title: enabled ? `${automation.name} enabled` : `${automation.name} disabled`,
          subtitle: 'Your automation is up to date.',
          durationMs: 3200,
        });
      },
      onError: () => {
        setPendingId(null);
        showFeedback({
          type: 'error',
          title: 'Automation not changed',
          subtitle: 'We couldn’t update this automation. Please try again.',
          durationMs: 3800,
        });
      },
    });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    try {
      await deleteMutation.mutateAsync(target.id);
      setConfirmDelete(null);
      showFeedback({
        type: 'success',
        title: 'Automation Deleted',
        subtitle: `"${target.name}" has been deleted.`,
        durationMs: 3200,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not delete automation.';
      showFeedback({
        type: 'error',
        title: 'Delete Failed',
        subtitle: message,
        durationMs: 3800,
      });
    }
  };

  return (
    <View style={styles.screenRoot}>
      {/* iOS Dynamic Island / Notch Confirmation Notification */}
      {confirmDelete ? (
        <View style={[styles.notchBackdrop, { paddingTop: insets.top + 8 }]}>
          <View style={styles.notchCapsule}>
            <View style={styles.notchLeft}>
              <View style={styles.notchIconBadge}>
                <Trash2 size={18} color="#EF4444" strokeWidth={2.2} />
              </View>
              <View style={styles.notchTextCol}>
                <Text style={styles.notchTitle}>Delete Automation?</Text>
                <Text style={styles.notchSubtitle} numberOfLines={1}>
                  {confirmDelete.name}
                </Text>
              </View>
            </View>
            <View style={styles.notchButtons}>
              <TouchableOpacity
                onPress={() => setConfirmDelete(null)}
                style={styles.notchCancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel delete"
              >
                <Text style={styles.notchCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleConfirmDelete()}
                disabled={deleteMutation.isPending}
                style={styles.notchConfirmBtn}
                accessibilityRole="button"
                accessibilityLabel="Confirm delete"
              >
                {deleteMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.notchConfirmText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="automationPageGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FFF8F2" />
            <Stop offset="52%" stopColor="#F8FAFD" />
            <Stop offset="100%" stopColor="#FFFFFF" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#automationPageGradient)" />
      </Svg>
      <CasaScreen backgroundColor="transparent" scrollable floatingNavigation="visible" contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerSlot}>
            <View style={styles.headerIcon}><MoreHorizontal size={20} color={colors.textPrimary} /></View>
          </View>
          <Text style={styles.headerTitle}>Automation</Text>
          <View style={styles.headerSlot}>
            <Pressable onPress={() => effectivePropertyId && navigation.navigate('AutomationCreate', { propertyId: effectivePropertyId })} accessibilityRole="button" accessibilityLabel="Create automation" style={styles.headerIcon}>
              <Plus size={20} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        {effectivePropertyId ? (
          <View style={styles.heroShell}>
            <ImageBackground source={require('../../../assets/schedule-hero-interior.jpg')} resizeMode="cover" style={styles.heroImage} imageStyle={styles.heroImageRadius}>
              <View style={styles.heroShade} />
              <AutomationHeroAnalytics total={automations?.length} active={automations ? activeCount : undefined} recentRuns={recentExecutionCount} />
              <View style={styles.heroCopyPanel}>
                <Text style={styles.heroKicker}>CASAHOST AUTOMATIONS</Text>
                <Text style={styles.heroTitle}>Automations</Text>
                <Text style={styles.heroSubtitle}>Smart moments that work for you</Text>
                <View style={styles.heroActiveRow}>
                  <View style={styles.heroDot} />
                  <Text style={styles.heroActive}>{automations ? `${activeCount} Active` : 'Active automations'}</Text>
                </View>
              </View>
              <View style={styles.heroStats}>
                <View style={styles.heroStat}><Text style={styles.heroStatValue}>{automations?.length ?? '—'}</Text><Text style={styles.heroStatLabel}>Automations</Text></View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStat}><Text style={styles.heroStatValue}>{automations ? activeCount : '—'}</Text><Text style={styles.heroStatLabel}>Active</Text></View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStat}><Text style={styles.heroStatValue}>{automations ? disabledCount : '—'}</Text><Text style={styles.heroStatLabel}>Disabled</Text></View>
                <View style={styles.heroDivider} />
                <View style={styles.heroStat}><Text style={styles.heroStatValue}>{recentExecutionCount ?? '—'}</Text><Text style={styles.heroStatLabel}>Recent runs</Text></View>
              </View>
            </ImageBackground>
          </View>
        ) : null}

        {propertiesLoading || (effectivePropertyId != null && isLoading) ? (
          <View style={styles.loadingList}><CasaSkeleton height={116} borderRadius={radii.card} /><CasaSkeleton height={116} borderRadius={radii.card} /><CasaSkeleton height={116} borderRadius={radii.card} /></View>
        ) : !effectivePropertyId ? (
          <CasaEmptyState title="Choose a property" description="Select an authorized property to view its automations." actionLabel="Open properties" onAction={() => navigation.navigate('MyProperties')} />
        ) : isError ? (
          <CasaErrorState message="We could not load automations for this property." onRetry={() => void refetch()} />
        ) : !automations || automations.length === 0 ? (
          <CasaEmptyState title="No automations yet" description="Automations created for this property will appear here." icon={<SlidersHorizontal size={28} color={colors.primary} />} />
        ) : (
          <View style={styles.directory}>
            <View style={styles.filterRow}>
              <View style={styles.filterGroup}>
                {(['ALL', 'ACTIVE', 'DISABLED'] as Filter[]).map((item) => (
                  <Pressable key={item} testID={`automation-filter-${item.toLowerCase()}`} onPress={() => setFilter(item)} style={[styles.filterChip, filter === item && styles.filterChipActive]} accessibilityRole="button" accessibilityState={{ selected: filter === item }}>
                    <Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item === 'ALL' ? 'All' : item === 'ACTIVE' ? 'Active' : 'Disabled'}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.filterIcon}><SlidersHorizontal size={18} color={colors.textPrimary} /></View>
            </View>
            {visibleAutomations.length === 0 ? (
              <CasaEmptyState title={filter === 'ACTIVE' ? 'No active automations' : 'No disabled automations'} description="Try another view to see the automations available for this property." />
            ) : visibleAutomations.map((automation, index) => (
              <SwipeableAutomationCard
                key={automation.id}
                automation={automation}
                index={index}
                latestStatus={latestExecutionByAutomation.get(automation.id)}
                pending={pendingId === automation.id}
                onToggle={(enabled) => handleToggle(automation, enabled)}
                onView={() => effectivePropertyId && navigation.navigate('AutomationDetails', { propertyId: effectivePropertyId, automationId: automation.id })}
                onEdit={() => effectivePropertyId && navigation.navigate('AutomationEdit', { propertyId: effectivePropertyId, automationId: automation.id })}
                onDelete={() => setConfirmDelete(automation)}
              />
            ))}
          </View>
        )}
      </CasaScreen>
    </View>
  );
};

const styles = StyleSheet.create({
  screenRoot: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: spacing.sm, paddingBottom: spacing.xl },
  header: { minHeight: 84, paddingTop: spacing.xs, paddingBottom: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { ...typography.screenHeading, color: colors.textPrimary },
  headerSlot: { width: 42 },
  headerIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  // Match the sibling Schedule hero shell so the two directory screens share
  // the same flagship geometry and safe edge spacing.
  heroShell: { height: 210, borderRadius: radii.cardProminent, overflow: 'hidden', marginBottom: spacing.md, ...shadows.card },
  heroImage: { flex: 1, justifyContent: 'space-between' },
  heroImageRadius: { borderRadius: radii.cardProminent },
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20, 16, 12, 0.46)' },
  heroCopyPanel: { padding: spacing.lg, paddingRight: 142, justifyContent: 'center' },
  heroKicker: { ...typography.caption, color: '#F7C5A2', letterSpacing: 1.1, marginBottom: 4, fontWeight: '700' },
  heroTitle: { ...typography.sectionHeading, color: '#FFFFFF', fontSize: 20, lineHeight: 26, width: '80%', fontWeight: '800' },
  heroSubtitle: { ...typography.caption, color: 'rgba(255,255,255,0.86)', marginTop: 3, width: '80%' },
  heroActive: { ...typography.bodyMedium, color: colors.textInverse },
  heroActiveRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  heroDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.success },
  heroStats: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  heroStat: { flex: 1, alignItems: 'center', gap: 2, minWidth: 0 },
  heroStatValue: { ...typography.cardHeading, color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  heroStatLabel: { ...typography.caption, color: 'rgba(255,255,255,0.76)', textAlign: 'center', fontSize: 10 },
  heroDivider: { width: 1, height: 18, backgroundColor: 'rgba(255,255,255,0.25)' },
  heroAnalyticsVisual: { position: 'absolute', right: 15, top: 19, width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  analyticsVisualGlow: { position: 'absolute', width: 76, height: 76, borderRadius: 38, backgroundColor: 'rgba(255,180,126,0.1)' },
  analyticsVisualChart: { width: 72, height: 62, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 4, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.32)' },
  analyticsVisualColumn: { width: 16, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  analyticsVisualBar: { width: 10, minHeight: 7, borderRadius: 5, backgroundColor: '#F7C5A2' },
  analyticsVisualBarPlaceholder: { height: 7, opacity: 0.35 },
  loadingList: { gap: spacing.md },
  directory: { marginTop: spacing.xs },
  filterRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  filterGroup: { flex: 1, flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radii.pill, padding: 4, borderWidth: 1, borderColor: colors.border },
  filterChip: { flex: 1, minHeight: 42, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  filterChipActive: { backgroundColor: colors.primary },
  filterText: { ...typography.bodyMedium, color: colors.textPrimary },
  filterTextActive: { color: colors.textInverse },
  filterIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.sm },

  // SWIPEABLE CARD STYLES
  swipeContainer: {
    position: 'relative',
    marginBottom: spacing.md,
    borderRadius: 24,
    overflow: 'hidden',
  },
  actionButtonsContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingRight: 10,
  },
  actionBtn: {
    width: 60,
    height: 82,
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
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  swipeableCardFront: {
    backgroundColor: 'transparent',
  },

  automationCard: {
    borderLeftWidth: 4,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    overflow: 'hidden',
    position: 'relative',
    ...shadows.card,
  },
  automationCardDisabled: {
    backgroundColor: '#FAFAFB',
    borderColor: '#EDEFF2',
  },
  cardWatermark: {
    position: 'absolute',
    top: -10,
    right: 48,
    zIndex: 0,
  },
  cardContentWrapper: {
    padding: spacing.md + 2,
    zIndex: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconOuterAura: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
  },
  iconInnerCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  automationName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    flex: 1,
  },
  activeLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  activeDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  activeLiveText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  toggleSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipelineContainer: {
    marginTop: spacing.md,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    gap: 6,
  },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  triggerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  triggerBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#DD6B20',
    letterSpacing: 0.4,
  },
  triggerText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    flex: 1,
    lineHeight: 18,
  },
  flowConnector: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    gap: 4,
  },
  flowLine: {
    width: 1,
    height: 8,
    backgroundColor: '#CBD5E1',
    marginLeft: 3,
  },
  actionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
  },
  actionBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  actionText: {
    ...typography.secondary,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginTop: spacing.sm,
    marginBottom: spacing.xs + 2,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  activityText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardSpinner: {
    marginLeft: spacing.xs,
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
