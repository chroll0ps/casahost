/**
 * CASAHOST Owner Mobile — M6-R2 Schedule Directory Screen
 * 
 * Sibling of Scenes and Automations. Flagship directory for scheduled scene executions.
 * Features:
 * - Flagship hero section with villa photography and luxury shade
 * - Flagship analytics KPIs (Schedules count, Active count, Runs count)
 * - Flagship filter pills (All Schedules, Active, Disabled)
 * - Flagship professional schedule cards with icon background effect and rail accent
 * - Server-authoritative next runs and human recurrence formatting
 * - Front CasaToggle with server-confirmed versioned PUT update
 * - Swipe-left Delete action with iOS dynamic island / notch confirmation HUD
 * - Full Spring Boot backend integration with centralized SSE realtime reconciliation
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  ImageBackground,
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
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Clock,
  Coffee,
  Eye,
  Film,
  Info,
  Moon,
  Pencil,
  Plus,
  Repeat,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
} from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useQueryClient } from '@tanstack/react-query';
import { useOwnerProperties } from '../../hooks/useProperties';
import {
  scheduleKeys,
  useDeleteSchedule,
  useOwnerScheduleRuns,
  useOwnerSchedules,
  useUpdateSchedule,
} from '../../hooks/useSchedules';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import {
  ScheduleDayOfWeek,
  ScheduleRecurrenceType,
  ScheduleSummaryDto,
} from '../../types/schedule';
import {
  CasaCard,
  CasaEmptyState,
  CasaErrorState,
  CasaIconButton,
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
import {
  getScheduleToggleErrorFeedback,
  scheduleNeedsFutureTimeBeforeEnable,
} from './scheduleEnablement';

type Filter = 'ALL' | 'ACTIVE' | 'DISABLED';

const schedulePalette = [
  {
    background: '#FFF4ED',
    foreground: '#EA580C',
    rail: '#FF5A0A',
    glow: 'rgba(255, 90, 10, 0.08)',
    border: 'rgba(255, 90, 10, 0.22)',
  },
  {
    background: '#F5F3FF',
    foreground: '#7C3AED',
    rail: '#8B5CF6',
    glow: 'rgba(139, 92, 246, 0.08)',
    border: 'rgba(139, 92, 246, 0.22)',
  },
  {
    background: '#ECFDF5',
    foreground: '#059669',
    rail: '#10B981',
    glow: 'rgba(16, 185, 129, 0.08)',
    border: 'rgba(16, 185, 129, 0.22)',
  },
  {
    background: '#EFF6FF',
    foreground: '#2563EB',
    rail: '#3B82F6',
    glow: 'rgba(59, 130, 246, 0.08)',
    border: 'rgba(59, 130, 246, 0.22)',
  },
];

export function formatLocalTime(localTimeStr: string | null | undefined): string {
  if (!localTimeStr) return '';
  const parts = localTimeStr.split(':');
  if (parts.length < 2) return localTimeStr;
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(minutes)) return localTimeStr;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  const displayMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${displayHours}:${displayMinutes} ${ampm}`;
}

const DAY_ABBREVIATIONS: Record<string, string> = {
  MONDAY: 'Mon',
  TUESDAY: 'Tue',
  WEDNESDAY: 'Wed',
  THURSDAY: 'Thu',
  FRIDAY: 'Fri',
  SATURDAY: 'Sat',
  SUNDAY: 'Sun',
};

const ORDERED_DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

export function formatRecurrence(
  recurrenceType: ScheduleRecurrenceType | null | undefined,
  daysOfWeek?: ScheduleDayOfWeek[] | null,
  startDate?: string | null
): string {
  switch (recurrenceType) {
    case 'ONCE': {
      if (startDate) {
        try {
          const date = new Date(startDate);
          if (!isNaN(date.getTime())) {
            const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            return `Once · ${monthNames[date.getUTCMonth()]} ${date.getUTCDate()}`;
          }
        } catch {
          // fallback
        }
      }
      return 'Once';
    }
    case 'DAILY':
      return 'Every day';
    case 'WEEKDAYS':
      return 'Weekdays';
    case 'WEEKENDS':
      return 'Weekends';
    case 'CUSTOM_DAYS': {
      if (!daysOfWeek || daysOfWeek.length === 0) return 'Custom days';
      const sorted = [...daysOfWeek].sort(
        (a, b) => ORDERED_DAYS.indexOf(a) - ORDERED_DAYS.indexOf(b)
      );
      return sorted.map((d) => DAY_ABBREVIATIONS[d] || d).join(', ');
    }
    default:
      return 'Scheduled';
  }
}

export function formatScheduleTiming(schedule: ScheduleSummaryDto): string {
  const recurrence = formatRecurrence(schedule.recurrenceType, schedule.daysOfWeek, schedule.startDate);
  const time = formatLocalTime(schedule.localTime);
  return time ? `${recurrence} · ${time}` : recurrence;
}

export function parseTimeComponents(localTimeStr: string | null | undefined): { time: string; period: string } {
  if (!localTimeStr) return { time: '--:--', period: '' };
  const parts = localTimeStr.split(':');
  if (parts.length < 2) return { time: localTimeStr, period: '' };
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(minutes)) return { time: localTimeStr, period: '' };
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  const displayMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return {
    time: `${displayHours}:${displayMinutes}`,
    period,
  };
}

export const ALL_WEEK_DAYS: { key: ScheduleDayOfWeek; label: string }[] = [
  { key: 'MONDAY', label: 'M' },
  { key: 'TUESDAY', label: 'T' },
  { key: 'WEDNESDAY', label: 'W' },
  { key: 'THURSDAY', label: 'T' },
  { key: 'FRIDAY', label: 'F' },
  { key: 'SATURDAY', label: 'S' },
  { key: 'SUNDAY', label: 'S' },
];

export function isDayActive(
  day: ScheduleDayOfWeek,
  recurrenceType: ScheduleRecurrenceType | null | undefined,
  daysOfWeek?: ScheduleDayOfWeek[] | null
): boolean {
  if (!recurrenceType) return false;
  if (recurrenceType === 'DAILY') return true;
  if (recurrenceType === 'WEEKDAYS') {
    return day !== 'SATURDAY' && day !== 'SUNDAY';
  }
  if (recurrenceType === 'WEEKENDS') {
    return day === 'SATURDAY' || day === 'SUNDAY';
  }
  if (recurrenceType === 'CUSTOM_DAYS') {
    return Array.isArray(daysOfWeek) && daysOfWeek.includes(day);
  }
  return false;
}

export function formatNextRun(nextRunAt: string | null | undefined, enabled: boolean): string {
  if (!enabled) return 'Disabled';
  if (!nextRunAt) return 'No upcoming run';

  try {
    const nextDate = new Date(nextRunAt);
    if (isNaN(nextDate.getTime())) return 'Scheduled';

    const now = new Date();
    const isToday =
      nextDate.getFullYear() === now.getFullYear() &&
      nextDate.getMonth() === now.getMonth() &&
      nextDate.getDate() === now.getDate();

    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const isTomorrow =
      nextDate.getFullYear() === tomorrow.getFullYear() &&
      nextDate.getMonth() === tomorrow.getMonth() &&
      nextDate.getDate() === tomorrow.getDate();

    const hours = nextDate.getHours();
    const minutes = nextDate.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const displayHours = hours % 12 === 0 ? 12 : hours % 12;
    const displayMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
    const timeStr = `${displayHours}:${displayMinutes} ${ampm}`;

    if (isToday) return `Next: Today · ${timeStr}`;
    if (isTomorrow) return `Next: Tomorrow · ${timeStr}`;

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `Next: ${monthNames[nextDate.getMonth()]} ${nextDate.getDate()} · ${timeStr}`;
  } catch {
    return 'Scheduled';
  }
}

function scheduleIcon(iconKey: string | null | undefined, size = 26, color: string = colors.textPrimary) {
  const key = iconKey?.toLowerCase() ?? '';
  if (key.includes('sun') || key.includes('morning') || key.includes('day') || key.includes('wake')) {
    return <Sun size={size} color={color} strokeWidth={2} />;
  }
  if (key.includes('moon') || key.includes('night') || key.includes('sleep') || key.includes('bed')) {
    return <Moon size={size} color={color} strokeWidth={2} />;
  }
  if (key.includes('coffee') || key.includes('breakfast') || key.includes('relax')) {
    return <Coffee size={size} color={color} strokeWidth={2} />;
  }
  if (key.includes('movie') || key.includes('cinema') || key.includes('film') || key.includes('tv')) {
    return <Film size={size} color={color} strokeWidth={2} />;
  }
  if (key.includes('calendar') || key.includes('event')) {
    return <CalendarDays size={size} color={color} strokeWidth={2} />;
  }
  return <Clock size={size} color={color} strokeWidth={2} />;
}

const SwipeableScheduleCard: React.FC<{
  schedule: ScheduleSummaryDto;
  index: number;
  isOpen: boolean;
  pending: boolean;
  onOpen: () => void;
  onClose: () => void;
  onToggle: (enabled: boolean) => void;
  onDetails: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({
  schedule,
  index,
  isOpen,
  pending,
  onOpen,
  onClose,
  onToggle,
  onDetails,
  onEdit,
  onDelete,
}) => {
  const palette = schedulePalette[index % schedulePalette.length];
  const translateX = useMemo(() => new Animated.Value(0), []);
  const { showFeedback } = useCommandFeedback();
  const parsedTime = parseTimeComponents(schedule.localTime);
  const isLive = schedule.enabled;
  const hasPassedScheduleTime = !isLive && scheduleNeedsFutureTimeBeforeEnable(schedule);

  const currentRail = isLive ? palette.rail : '#CBD5E1';
  const currentIconBg = isLive ? palette.background : '#F8FAFC';
  const currentIconAuraBg = isLive ? (palette.glow || 'rgba(255, 90, 10, 0.08)') : '#F1F5F9';
  const currentIconAuraBorder = isLive ? (palette.border || '#E2E8F0') : '#E2E8F0';
  const currentIconFg = isLive ? palette.foreground : '#94A3B8';
  const currentWatermark = isLive ? palette.rail : '#94A3B8';
  const currentTimingBg = isLive ? (palette.glow || 'rgba(255, 90, 10, 0.08)') : '#F1F5F9';
  const currentTimingBorder = isLive ? (palette.border || '#E2E8F0') : '#E2E8F0';
  const currentTimingFg = isLive ? palette.foreground : '#64748B';
  const currentActionBadgeBg = isLive ? (palette.glow || 'rgba(255, 90, 10, 0.08)') : '#F1F5F9';
  const currentActionBadgeBorder = isLive ? (palette.border || '#E2E8F0') : '#E2E8F0';
  const currentActionBadgeFg = isLive ? palette.foreground : '#94A3B8';

  const snapTo = useCallback(
    (toValue: number) => {
      Animated.spring(translateX, {
        toValue,
        useNativeDriver: true,
        friction: 8,
        tension: 40,
      }).start();
    },
    [translateX]
  );

  useEffect(() => {
    if (!isOpen) {
      snapTo(0);
    }
  }, [isOpen, snapTo]);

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
            onOpen();
          } else {
            snapTo(0);
            onClose();
          }
        },
        onPanResponderTerminate: () => {
          translateX.flattenOffset();
          snapTo(0);
          onClose();
        },
      }),
    [onClose, onOpen, snapTo, translateX]
  );

  const btnOpacity = translateX.interpolate({
    inputRange: [-216, -20, 0],
    outputRange: [1, 0.4, 0],
    extrapolate: 'clamp',
  });

  const btnScale = translateX.interpolate({
    inputRange: [-216, -30, 0],
    outputRange: [1, 0.85, 0.6],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.swipeContainer}>
      {/* Background iOS Action Buttons (View + Edit + Delete) */}
      <View style={styles.actionButtonsContainer}>
        {/* VIEW: Blue */}
        <Animated.View
          style={{
            opacity: btnOpacity,
            transform: [{ scale: btnScale }],
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(0);
              onClose();
              onDetails();
            }}
            style={[styles.actionBtn, styles.actionBtnView]}
            accessibilityRole="button"
            accessibilityLabel={`View ${schedule.name}`}
            testID={`schedule-view-btn-${schedule.id}`}
          >
            <Eye size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.actionBtnText}>View</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* EDIT: Emerald */}
        <Animated.View
          style={{
            opacity: btnOpacity,
            transform: [{ scale: btnScale }],
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(0);
              onClose();
              onEdit();
            }}
            style={[styles.actionBtn, styles.actionBtnEdit]}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${schedule.name}`}
            testID={`schedule-edit-btn-${schedule.id}`}
          >
            <Pencil size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.actionBtnText}>Edit</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* DELETE: Red */}
        <Animated.View
          style={{
            opacity: btnOpacity,
            transform: [{ scale: btnScale }],
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(0);
              onClose();
              onDelete();
            }}
            style={[styles.actionBtn, styles.actionBtnDelete]}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${schedule.name}`}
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
            if (isOpen) {
              snapTo(0);
              onClose();
            } else {
              onDetails();
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={`${schedule.name} schedule card`}
        >
          <CasaCard
            padding="none"
            elevation="none"
            bordered={false}
            style={[
              styles.scheduleCard,
              !isLive && styles.scheduleCardDisabled,
            ]}
          >
            {/* Signature Luxury Accent Rail */}
            <View
              style={[
                styles.cardAccentRail,
                { backgroundColor: currentRail },
              ]}
            />

            {/* Ambient Background Watermark Dial */}
            <View pointerEvents="none" style={styles.cardWatermark}>
              <Clock size={104} color={currentWatermark} strokeWidth={1} style={{ opacity: isLive ? 0.045 : 0.025 }} />
            </View>

            <View style={styles.cardContentWrapper}>
              {/* TOP HEADER ROW: Concentric Glowing Aura Icon, Schedule Name, Active Badge, CasaToggle */}
              <View style={styles.cardHeaderRow}>
                {/* Flagship Icon Aura with Concentric Glow Effect */}
                <View
                  style={[
                    styles.iconOuterAura,
                    {
                      backgroundColor: currentIconAuraBg,
                      borderColor: currentIconAuraBorder,
                    },
                  ]}
                >
                  <View style={[styles.iconInnerCircle, { backgroundColor: currentIconBg }]}>
                    {scheduleIcon(schedule.iconKey, 23, currentIconFg)}
                  </View>
                </View>

                {/* Schedule Name & Active State Badge */}
                <View style={styles.headerTextCol}>
                  <View style={styles.nameRow}>
                    <Text
                      style={[
                        styles.scheduleName,
                        !isLive && styles.scheduleNameDisabled,
                      ]}
                      numberOfLines={1}
                    >
                      {schedule.name}
                    </Text>
                    {isLive ? (
                      <View style={[styles.activeLivePill, { backgroundColor: palette.glow || 'rgba(255, 90, 10, 0.08)', borderColor: palette.border || '#E2E8F0' }]}>
                        <View style={[styles.activeDot, { backgroundColor: palette.rail }]} />
                        <Text style={[styles.activeLiveText, { color: palette.foreground }]}>LIVE</Text>
                      </View>
                    ) : (
                      <View style={styles.pausedPill}>
                        <Text style={styles.pausedPillText}>PAUSED</Text>
                      </View>
                    )}
                  </View>
                  {schedule.description ? (
                    <Text style={styles.scheduleDescription} numberOfLines={1}>
                      {schedule.description}
                    </Text>
                  ) : null}
                </View>

                {/* Toggle on Top Right */}
                <View style={styles.toggleSlot}>
                  <CasaToggle
                    value={schedule.enabled}
                    onValueChange={onToggle}
                    disabled={pending || hasPassedScheduleTime}
                    accessibilityLabel={`${schedule.name} enabled toggle`}
                    testID={`schedule-toggle-${schedule.id}`}
                  />
                </View>
              </View>

              {/* AUTHENTIC TIMEPIECE HERO: Large Digital Clock & Timing Badge */}
              <View style={[styles.timepieceHero, !isLive && styles.timepieceHeroDisabled]}>
                <View style={styles.clockHeroRow}>
                  <View style={styles.digitalClockBlock}>
                    <Text
                      style={[
                        styles.heroClockDigits,
                        !isLive && styles.heroClockDigitsDisabled,
                      ]}
                    >
                      {parsedTime.time}
                    </Text>
                    {parsedTime.period ? (
                      <View
                        style={[
                          styles.heroPeriodBadge,
                          {
                            backgroundColor: isLive ? (palette.glow || 'rgba(255, 90, 10, 0.08)') : '#F1F5F9',
                            borderColor: isLive ? (palette.border || '#E2E8F0') : '#E2E8F0',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.heroPeriodText,
                            { color: isLive ? palette.foreground : '#94A3B8' },
                          ]}
                        >
                          {parsedTime.period}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Timing Pill (e.g. Weekdays · 7:30 AM) */}
                  <View style={[styles.timingPill, { backgroundColor: currentTimingBg, borderColor: currentTimingBorder }]}>
                    <Repeat size={11} color={currentTimingFg} strokeWidth={2.4} />
                    <Text style={[styles.timingPillText, { color: currentTimingFg }]}>
                      {formatScheduleTiming(schedule)}
                    </Text>
                  </View>
                </View>

                {/* 7-DAY REPEAT RIBBON: Track with Illuminated Active Days */}
                <View style={styles.weekRibbonRow}>
                  <View style={styles.weekTrack}>
                    {ALL_WEEK_DAYS.map(({ key, label }) => {
                      const active = isDayActive(key, schedule.recurrenceType, schedule.daysOfWeek);
                      const isHighlighted = active && isLive;
                      return (
                        <View
                          key={key}
                          style={[
                            styles.dayDot,
                            isHighlighted
                              ? [styles.dayDotActive, { backgroundColor: palette.rail }]
                              : active
                              ? [styles.dayDotActive, { backgroundColor: '#94A3B8' }]
                              : styles.dayDotInactive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayDotText,
                              active ? styles.dayDotTextActive : styles.dayDotTextInactive,
                            ]}
                          >
                            {label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* ACTION STAGE: THEN (MATCHING AUTOMATION WORKFLOW UX) */}
              <View style={styles.stageRow}>
                <View style={[styles.actionBadge, { backgroundColor: currentActionBadgeBg, borderColor: currentActionBadgeBorder }]}>
                  <Sparkles size={11} color={currentActionBadgeFg} strokeWidth={2.4} />
                  <Text style={[styles.actionBadgeText, { color: currentActionBadgeFg }]}>THEN</Text>
                </View>
                <Text
                  style={[
                    styles.actionText,
                    !isLive && styles.actionTextDisabled,
                  ]}
                  numberOfLines={1}
                >
                  {schedule.sceneName ? `Runs ${schedule.sceneName}` : 'Linked scene unavailable'}
                </Text>
              </View>

              {/* DIVIDER */}
              <View style={styles.cardDivider} />

              {/* FOOTER: Next Run Activity Status & Navigation Hint */}
              <View style={styles.cardFooter}>
                <View style={styles.activityRow}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: isLive ? '#10B981' : '#9CA3AF' },
                    ]}
                  />
                  <Text
                    style={[
                      styles.activityText,
                      !isLive && styles.activityTextDisabled,
                    ]}
                    numberOfLines={1}
                  >
                    {formatNextRun(schedule.nextRunAt, schedule.enabled)}
                  </Text>
                </View>

                <View style={styles.footerRight}>
                  {pending ? (
                    <ActivityIndicator size="small" color={colors.primary} style={styles.cardSpinner} />
                  ) : (
                    <View style={styles.footerActions}>
                      {hasPassedScheduleTime ? (
                        <TouchableOpacity
                          onPress={() => {
                            showFeedback({
                              type: 'info',
                              title: 'Schedule time has passed',
                              subtitle: 'Edit the time to enable this schedule.',
                              durationMs: 4200,
                            });
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`Why ${schedule.name} cannot be enabled`}
                          testID={`schedule-past-info-${schedule.id}`}
                          style={styles.pastInfoButton}
                        >
                          <Info size={16} color="#B45309" strokeWidth={2.3} />
                        </TouchableOpacity>
                      ) : null}
                      <ChevronRight size={18} color={isLive ? colors.textMuted : '#CBD5E1'} />
                    </View>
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

export const ScheduleScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  let navigation: any;
  try {
    navigation = useNavigation<any>();
  } catch {
    navigation = {
      navigate: () => {},
      goBack: () => {},
      canGoBack: () => false,
    };
  }
  const queryClient = useQueryClient();
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties, isLoading: propertiesLoading } = useOwnerProperties();
  const effectivePropertyId = resolveEffectivePropertyId(selectedPropertyId, properties);

  const {
    data: schedules,
    isLoading,
    isError,
    refetch,
  } = useOwnerSchedules(effectivePropertyId);

  const { data: runsData } = useOwnerScheduleRuns(effectivePropertyId);

  const updateMutation = useUpdateSchedule(effectivePropertyId);
  const deleteMutation = useDeleteSchedule(effectivePropertyId);
  const { showFeedback } = useCommandFeedback();

  const [filter, setFilter] = useState<Filter>('ALL');
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [openScheduleId, setOpenScheduleId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ScheduleSummaryDto | null>(null);
  const previousPropertyId = useRef<number | null>(null);

  // Close open swipe card and reconcile on property change
  useEffect(() => {
    if (previousPropertyId.current !== null && previousPropertyId.current !== effectivePropertyId) {
      setOpenScheduleId(null);
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.all });
    }
    previousPropertyId.current = effectivePropertyId;
  }, [effectivePropertyId, queryClient]);

  const activeProperty = useMemo(() => {
    return properties?.find((p) => p.id === effectivePropertyId);
  }, [properties, effectivePropertyId]);

  const visibleSchedules = useMemo(() => {
    if (!schedules) return [];
    if (filter === 'ACTIVE') return schedules.filter((s) => s.enabled);
    if (filter === 'DISABLED') return schedules.filter((s) => !s.enabled);
    return schedules;
  }, [schedules, filter]);

  const activeCount = schedules?.filter((s) => s.enabled).length ?? 0;
  const disabledCount = schedules?.filter((s) => !s.enabled).length ?? 0;
  const runsCount =
    runsData?.page?.totalElements ??
    runsData?.totalElements ??
    (Array.isArray(runsData?.content) ? runsData.content.length : 0);

  const handleToggle = (schedule: ScheduleSummaryDto, enabled: boolean) => {
    if (pendingId != null) return;
    setPendingId(schedule.id);
    setOpenScheduleId(null);

    updateMutation.mutateToggle(schedule.id, enabled, {
      onSuccess: () => {
        setPendingId(null);
        showFeedback({
          type: 'success',
          title: enabled ? 'Schedule enabled' : 'Schedule disabled',
          subtitle: `"${schedule.name}" is up to date.`,
          durationMs: 3200,
        });
      },
      onError: (error: unknown) => {
        setPendingId(null);
        const feedback = getScheduleToggleErrorFeedback(error);
        showFeedback({ ...feedback, durationMs: feedback.type === 'info' ? 4200 : 3800 });
      },
    });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    try {
      await deleteMutation.mutateAsync(target.id);
      setConfirmDelete(null);
      setOpenScheduleId(null);
      showFeedback({
        type: 'success',
        title: 'Schedule deleted',
        subtitle: `"${target.name}" has been removed.`,
        durationMs: 3200,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not delete schedule.';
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
                <Text style={styles.notchTitle}>Delete schedule?</Text>
                <Text style={styles.notchSubtitle} numberOfLines={1}>
                  This schedule will no longer run.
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

      {/* Flagship Ambient Gradient */}
      <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="schedulePageGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FFF8F2" />
            <Stop offset="52%" stopColor="#F8FAFD" />
            <Stop offset="100%" stopColor="#FFFFFF" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#schedulePageGradient)" />
      </Svg>

      <CasaScreen
        backgroundColor="transparent"
        scrollable
        floatingNavigation="visible"
        contentContainerStyle={styles.content}
      >
        {/* TOP HEADER MATCHING SCENES SCREEN */}
        <View style={styles.topHeader}>
          <CasaIconButton
            icon={<ArrowLeft size={20} color={colors.textPrimary} />}
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate('Home');
              }
            }}
            accessibilityLabel="Go back"
            variant="outline"
            size={42}
          />
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>Schedules</Text>
            <Text style={styles.headerSubtitle}>Automate your daily scenes with effortless timing.</Text>
          </View>
          <View style={styles.headerRightSlot} />
          <TouchableOpacity
            onPress={() => {
              if (effectivePropertyId) {
                navigation.navigate('ScheduleCreate', {
                  propertyId: effectivePropertyId,
                });
              }
            }}
            style={styles.headerPlusBtn}
            accessibilityRole="button"
            accessibilityLabel="Create Schedule"
            testID="schedule-create-btn"
          >
            <Plus size={22} color="#FFFFFF" strokeWidth={2.5} />
          </TouchableOpacity>
        </View>

        {/* FLAGSHIP HERO SECTION MATCHING SCENES SCREEN */}
        {effectivePropertyId ? (
          <View style={styles.heroShell}>
            <ImageBackground
              source={require('../../../assets/schedule-hero-interior.jpg')}
              resizeMode="cover"
              style={styles.heroImage}
              imageStyle={styles.heroImageRadius}
            >
              <View style={styles.heroShade} />
              <View style={styles.heroCopyPanel}>
                <Text style={styles.heroKicker}>CASAHOST SCHEDULING</Text>
                <Text style={styles.heroTitle}>Automate your daily scenes with effortless timing.</Text>
              </View>

              {/* FLAGSHIP ANALYTICS KPIS */}
              <View style={styles.heroStats}>
                <View style={styles.heroStat}>
                  <View style={[styles.heroStatIconBadge, { backgroundColor: '#FFF4ED', borderColor: '#FED7AA' }]}>
                    <Clock size={16} color="#FF5A0A" />
                  </View>
                  <Text style={styles.heroStatValue}>{schedules?.length ?? '—'}</Text>
                  <Text style={styles.heroStatLabel}>Schedules</Text>
                </View>

                <View style={styles.heroStatDivider} />

                <View style={styles.heroStat}>
                  <View style={[styles.heroStatIconBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                    <Activity size={16} color="#10B981" />
                  </View>
                  <Text style={styles.heroStatValue}>{schedules ? activeCount : '—'}</Text>
                  <Text style={styles.heroStatLabel}>Active</Text>
                </View>

                <View style={styles.heroStatDivider} />

                <View style={styles.heroStat}>
                  <View style={[styles.heroStatIconBadge, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                    <TrendingUp size={16} color="#3B82F6" />
                  </View>
                  <Text style={styles.heroStatValue}>{runsCount}</Text>
                  <Text style={styles.heroStatLabel}>Runs</Text>
                </View>
              </View>
            </ImageBackground>
          </View>
        ) : null}

        {/* FLAGSHIP FILTER PILLS MATCHING SCENES SCREEN */}
        <View style={styles.filterPillsRow}>
          <TouchableOpacity
            style={[styles.filterPill, filter === 'ALL' && styles.filterPillActive]}
            onPress={() => {
              setFilter('ALL');
              setOpenScheduleId(null);
            }}
            accessibilityRole="tab"
            accessibilityLabel="All schedules filter"
            testID="schedule-filter-all"
          >
            <Text
              style={[
                styles.filterPillText,
                filter === 'ALL' && styles.filterPillTextActive,
              ]}
            >
              All {schedules ? `(${schedules.length})` : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, filter === 'ACTIVE' && styles.filterPillActive]}
            onPress={() => {
              setFilter('ACTIVE');
              setOpenScheduleId(null);
            }}
            accessibilityRole="tab"
            accessibilityLabel="Active schedules filter"
            testID="schedule-filter-active"
          >
            <Text
              style={[
                styles.filterPillText,
                filter === 'ACTIVE' && styles.filterPillTextActive,
              ]}
            >
              Active ({activeCount})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, filter === 'DISABLED' && styles.filterPillActive]}
            onPress={() => {
              setFilter('DISABLED');
              setOpenScheduleId(null);
            }}
            accessibilityRole="tab"
            accessibilityLabel="Disabled schedules filter"
            testID="schedule-filter-disabled"
          >
            <Text
              style={[
                styles.filterPillText,
                filter === 'DISABLED' && styles.filterPillTextActive,
              ]}
            >
              Disabled ({disabledCount})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Directory Content */}
        {isLoading || propertiesLoading ? (
          <View style={styles.skeletonContainer}>
            <CasaSkeleton width="100%" height={118} borderRadius={radii.card} style={styles.skeletonCard} />
            <CasaSkeleton width="100%" height={118} borderRadius={radii.card} style={styles.skeletonCard} />
            <CasaSkeleton width="100%" height={118} borderRadius={radii.card} style={styles.skeletonCard} />
          </View>
        ) : isError ? (
          <CasaErrorState
            title="Schedules couldn't be loaded."
            message="Please check your connection and try again."
            onRetry={() => void refetch()}
          />
        ) : visibleSchedules.length === 0 ? (
          <CasaEmptyState
            title="No schedules yet"
            description="Run your Scenes automatically at the time that suits you."
            actionLabel="+ Create Schedule"
            onAction={() => {
              if (effectivePropertyId) {
                navigation.navigate('ScheduleCreate', {
                  propertyId: effectivePropertyId,
                });
              }
            }}
          />
        ) : (
          <View style={styles.cardsList}>
            {visibleSchedules.map((schedule, idx) => (
              <SwipeableScheduleCard
                key={schedule.id}
                schedule={schedule}
                index={idx}
                isOpen={openScheduleId === schedule.id}
                pending={pendingId === schedule.id}
                onOpen={() => setOpenScheduleId(schedule.id)}
                onClose={() => {
                  if (openScheduleId === schedule.id) setOpenScheduleId(null);
                }}
                onToggle={(enabled) => handleToggle(schedule, enabled)}
                onDetails={() => {
                  if (effectivePropertyId) {
                    navigation.navigate('ScheduleDetails', {
                      scheduleId: schedule.id,
                      propertyId: effectivePropertyId,
                    });
                  }
                }}
                onEdit={() => {
                  if (effectivePropertyId) {
                    navigation.navigate('ScheduleEdit', {
                      scheduleId: schedule.id,
                      propertyId: effectivePropertyId,
                    });
                  }
                }}
                onDelete={() => setConfirmDelete(schedule)}
              />
            ))}
          </View>
        )}
      </CasaScreen>
    </View>
  );
};

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  content: {
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl + 40,
  },
  topHeader: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: spacing.xs,
  },
  headerCenter: {
    alignItems: 'center',
    flex: 1,
  },
  headerTitle: {
    ...typography.screenHeading,
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  headerRightSlot: {
    width: 42,
    height: 42,
  },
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
    height: 210,
    borderRadius: radii.cardProminent,
    overflow: 'hidden',
    marginBottom: spacing.md,
    ...shadows.card,
  },
  heroImage: {
    flex: 1,
    justifyContent: 'space-between',
  },
  heroImageRadius: {
    borderRadius: radii.cardProminent,
  },
  heroShade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(20, 16, 12, 0.46)',
  },
  heroCopyPanel: {
    padding: spacing.lg,
    justifyContent: 'center',
  },
  heroKicker: {
    ...typography.caption,
    color: '#F7C5A2',
    letterSpacing: 1.1,
    marginBottom: 4,
    fontWeight: '700',
  },
  heroTitle: {
    ...typography.sectionHeading,
    color: '#FFFFFF',
    fontSize: 20,
    lineHeight: 26,
    width: '80%',
    fontWeight: '800',
  },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  heroStat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroStatIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroStatValue: {
    ...typography.cardHeading,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  heroStatLabel: {
    ...typography.caption,
    color: 'rgba(255,255,255,0.76)',
  },
  heroStatDivider: {
    width: 1,
    height: 18,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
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
  skeletonContainer: {
    gap: spacing.md,
  },
  skeletonCard: {
    marginBottom: spacing.xs,
  },
  cardsList: {
    gap: spacing.md,
  },
  swipeContainer: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    ...shadows.subtle,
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
    paddingRight: spacing.xs,
    gap: 6,
    zIndex: 1,
  },
  actionBtn: {
    width: 64,
    height: 84,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  actionBtnEdit: {
    backgroundColor: '#10B981',
  },
  actionBtnView: {
    backgroundColor: '#2563EB',
  },
  actionBtnDelete: {
    backgroundColor: '#EF4444',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  swipeableCardFront: {
    zIndex: 2,
    backgroundColor: 'transparent',
  },
  scheduleCard: {
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E8EC',
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 0,
  },
  scheduleCardDisabled: {
    backgroundColor: '#FAFAFB',
    borderColor: '#EDEFF2',
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  cardAccentRail: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    zIndex: 3,
  },
  cardWatermark: {
    position: 'absolute',
    top: -10,
    right: 48,
    zIndex: 0,
  },
  cardContentWrapper: {
    padding: spacing.md,
    zIndex: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconOuterAura: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconInnerCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
    justifyContent: 'space-between',
    marginBottom: 2,
    gap: 8,
  },
  scheduleName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    flex: 1,
    marginRight: spacing.sm,
  },
  scheduleNameDisabled: {
    color: '#64748B',
  },
  scheduleDescription: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 1,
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
  pausedPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  pausedPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.4,
  },
  timepieceHero: {
    marginTop: spacing.sm,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: spacing.sm + 4,
    borderWidth: 1,
    borderColor: '#EEF2F6',
    gap: 10,
  },
  timepieceHeroDisabled: {
    backgroundColor: '#FAFAFB',
    borderColor: '#F1F5F9',
  },
  clockHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  digitalClockBlock: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  heroClockDigits: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  heroClockDigitsDisabled: {
    color: '#94A3B8',
  },
  heroPeriodBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  heroPeriodText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  timingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  timingPillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  weekRibbonRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  weekTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayDotActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
  },
  dayDotInactive: {
    backgroundColor: '#E2E8F0',
  },
  dayDotText: {
    fontSize: 11,
    fontWeight: '700',
  },
  dayDotTextActive: {
    color: '#FFFFFF',
  },
  dayDotTextInactive: {
    color: '#64748B',
  },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.xs + 4,
    paddingHorizontal: 2,
  },
  actionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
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
  actionTextDisabled: {
    color: '#94A3B8',
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#EEF2F6',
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
    fontWeight: '500',
    color: colors.textSecondary,
  },
  activityTextDisabled: {
    color: colors.textMuted,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pastInfoButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  cardSpinner: {
    marginLeft: spacing.xs,
  },
  notchBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 999,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  notchCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(23, 25, 29, 0.96)',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 14,
    width: '100%',
    maxWidth: 400,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  notchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: spacing.sm,
    gap: 10,
  },
  notchIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notchTextCol: {
    flex: 1,
  },
  notchTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  notchSubtitle: {
    fontSize: 11,
    color: '#A0A6B1',
    marginTop: 1,
  },
  notchButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  notchCancelBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  notchCancelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#E6E8EC',
  },
  notchConfirmBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#EF4444',
    minWidth: 56,
    alignItems: 'center',
  },
  notchConfirmText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
