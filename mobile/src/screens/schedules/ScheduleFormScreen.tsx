/**
 * CASAHOST Owner Mobile — M6-R3 Schedule Create & Edit Screen
 *
 * Pixel-perfect implementation based on:
 * `design-reference v2/schedule edit plat.png`
 * Sibling of AutomationFormScreen and SceneFormScreen.
 *
 * Backend Truth:
 * - Create: POST /api/owner/schedules
 * - Edit: PUT /api/owner/schedules/{id} (with optimistic version locking)
 * - Load: GET /api/owner/schedules/{id}
 * - Scenes: GET /api/owner/scenes?propertyId={id}
 * - Property context is immutable and strictly preserved.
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
  ArrowLeft,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock,
  Coffee,
  Film,
  Layers,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  X,
  Repeat,
} from 'lucide-react-native';

import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerScenes } from '../../hooks/useScenes';
import {
  useCreateSchedule,
  useOwnerSchedule,
  useSaveSchedule,
} from '../../hooks/useSchedules';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { useAuthStore } from '../../auth/auth-store';
import {
  CreateScheduleRequest,
  ScheduleDayOfWeek,
  ScheduleDetailDto,
  ScheduleRecurrenceType,
  UpdateScheduleRequest,
} from '../../types/schedule';
import { SceneSummaryDto } from '../../types/scene';
import { OwnerPropertyDto } from '../../types/property';
import { UserProfile } from '../../auth/types';
import { RootStackParamList } from '../../navigation/types';
import {
  CasaBottomNavigation,
  CasaButton,
  CasaErrorState,
  CasaIconButton,
  CasaSkeleton,
  CasaToggle,
  colors,
  radii,
  shadows,
  spacing,
  typography,
} from '../../design-system';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';

type FormRoute = RouteProp<RootStackParamList, 'ScheduleCreate' | 'ScheduleEdit'>;
type Navigation = NativeStackNavigationProp<RootStackParamList>;

// 7-day order matching ISO / Spring DayOfWeek
const WEEK_DAYS: { key: ScheduleDayOfWeek; label: string; short: string }[] = [
  { key: 'MONDAY', label: 'Mon', short: 'M' },
  { key: 'TUESDAY', label: 'Tue', short: 'T' },
  { key: 'WEDNESDAY', label: 'Wed', short: 'W' },
  { key: 'THURSDAY', label: 'Thu', short: 'T' },
  { key: 'FRIDAY', label: 'Fri', short: 'F' },
  { key: 'SATURDAY', label: 'Sat', short: 'S' },
  { key: 'SUNDAY', label: 'Sun', short: 'S' },
];

export const RECURRENCE_OPTIONS: {
  key: ScheduleRecurrenceType;
  label: string;
  subtitle: string;
}[] = [
  { key: 'DAILY', label: 'Every Day', subtitle: 'Repeats all 7 days' },
  { key: 'WEEKDAYS', label: 'Weekdays', subtitle: 'Mon to Fri' },
  { key: 'WEEKENDS', label: 'Weekends', subtitle: 'Sat and Sun' },
  { key: 'CUSTOM_DAYS', label: 'Custom days', subtitle: 'Select specific days' },
  { key: 'ONCE', label: 'One-time', subtitle: 'Runs once at set date' },
];

export const CANONICAL_ICONS = [
  { key: 'clock', label: 'Time', icon: Clock },
  { key: 'sun', label: 'Morning', icon: Sun },
  { key: 'moon', label: 'Night', icon: Moon },
  { key: 'coffee', label: 'Breakfast', icon: Coffee },
  { key: 'calendar', label: 'Planned', icon: CalendarDays },
  { key: 'film', label: 'Cinema', icon: Film },
  { key: 'sparkles', label: 'Vibe', icon: Sparkles },
];

// Curated list of reliable, standard IANA Zone IDs
export const IANA_TIMEZONES = [
  { id: 'Africa/Casablanca', label: 'Casablanca, Rabat (GMT+01:00)', region: 'Morocco' },
  { id: 'Europe/Paris', label: 'Paris, Madrid, Rome (GMT+02:00)', region: 'Europe' },
  { id: 'Europe/London', label: 'London, Dublin, Lisbon (GMT+01:00)', region: 'Europe' },
  { id: 'America/New_York', label: 'New York, Miami, Toronto (EDT)', region: 'Americas' },
  { id: 'America/Chicago', label: 'Chicago, Dallas (CDT)', region: 'Americas' },
  { id: 'America/Denver', label: 'Denver, Phoenix (MDT)', region: 'Americas' },
  { id: 'America/Los_Angeles', label: 'Los Angeles, San Francisco (PDT)', region: 'Americas' },
  { id: 'Asia/Dubai', label: 'Dubai, Abu Dhabi (GST)', region: 'Middle East' },
  { id: 'Asia/Riyadh', label: 'Riyadh, Jeddah (AST)', region: 'Middle East' },
  { id: 'Asia/Tokyo', label: 'Tokyo, Osaka (JST)', region: 'Asia' },
  { id: 'Asia/Singapore', label: 'Singapore (SGT)', region: 'Asia' },
  { id: 'Australia/Sydney', label: 'Sydney, Melbourne (AEST)', region: 'Australia' },
  { id: 'UTC', label: 'Coordinated Universal Time (UTC)', region: 'Global' },
];

export function getTodayLocalDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLocalTimeDisplay(localTimeStr: string): string {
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

export function formatLocalDateDisplay(dateStr?: string | null): string {
  if (!dateStr) return 'No date set';
  try {
    const [year, month, day] = dateStr.split('-').map((v) => parseInt(v, 10));
    if (!year || !month || !day) return dateStr;
    const date = new Date(year, month - 1, day);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  } catch {
    return dateStr;
  }
}

export function getDefaultTimezone(property?: OwnerPropertyDto | null, user?: UserProfile | null): string {
  if ((property as any)?.timezone) return (property as any).timezone;
  if ((user as any)?.timezone) return (user as any).timezone;
  try {
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (deviceTz && deviceTz.includes('/')) return deviceTz;
  } catch {
    // fallback
  }
  return 'UTC';
}

export function mapScheduleError(error: unknown): string {
  const code = (error as any)?.code || (error as any)?.response?.data?.code;
  const status = (error as any)?.statusCode || (error as any)?.response?.status;
  const message = (error as any)?.message || (error as any)?.response?.data?.message;

  if (code === 'SCHEDULE_VERSION_CONFLICT' || status === 409) {
    return 'This schedule was changed elsewhere. Please reload the latest version.';
  }
  if (code === 'SCHEDULE_PROPERTY_IMMUTABLE') {
    return 'A schedule cannot be moved to another property.';
  }
  if (code === 'SCHEDULE_MANAGEMENT_FORBIDDEN' || status === 403) {
    return 'You do not have permission to modify schedules for this property.';
  }
  if (code === 'SCENE_NOT_FOUND' || (status === 404 && message?.includes('Scene'))) {
    return 'The selected Scene is no longer available on this property.';
  }
  if (code === 'SCHEDULE_NOT_FOUND' || status === 404) {
    return 'This schedule is no longer available.';
  }
  if (code === 'SCHEDULE_ONCE_IN_PAST') {
    return 'One-time schedules must be set in the future.';
  }
  if (code === 'INVALID_SCHEDULE_DATE_RANGE') {
    return 'End date cannot be earlier than start date.';
  }
  if (code === 'INVALID_SCHEDULE_DAYS') {
    return 'Please select at least one day for custom recurrence.';
  }
  if (code === 'INVALID_SCHEDULE_TIMEZONE') {
    return 'Please select a valid IANA timezone.';
  }
  if (code === 'INVALID_SCHEDULE_RECURRENCE') {
    return 'The recurrence configuration is incomplete.';
  }
  if (error instanceof Error && error.message.toLowerCase().includes('offline')) {
    return "You're offline. Reconnect to save this schedule.";
  }
  return 'Schedule couldn’t be saved. Please try again.';
}

export interface ScheduleFormState {
  name: string;
  description: string;
  iconKey: string;
  sceneId: number | null;
  recurrenceType: ScheduleRecurrenceType;
  daysOfWeek: ScheduleDayOfWeek[];
  localTime: string; // HH:mm:ss
  startDate: string; // YYYY-MM-DD
  hasEndDate: boolean;
  endDate: string | null; // YYYY-MM-DD
  timezone: string;
  enabled: boolean;
}

export interface ScheduleFormScreenProps {
  mode?: 'create' | 'edit';
  scheduleId?: number;
  propertyId?: number;
}

export const ScheduleFormScreen: React.FC<ScheduleFormScreenProps> = ({
  mode: propMode,
  scheduleId: propScheduleId,
  propertyId: propPropertyId,
}) => {
  const insets = useSafeAreaInsets();
  let navigation: any;
  try {
    navigation = useNavigation<any>();
  } catch {
    navigation = {
      navigate: () => {},
      goBack: () => {},
      canGoBack: () => false,
      addListener: () => () => {},
      dispatch: () => {},
    };
  }
  let route: any;
  try {
    route = useRoute<any>();
  } catch {
    route = {
      name: propMode === 'edit' ? 'ScheduleEdit' : 'ScheduleCreate',
      params: propPropertyId ? { propertyId: propPropertyId } : {},
    };
  }
  const { showFeedback } = useCommandFeedback();

  const isEdit = propMode ? propMode === 'edit' : (route?.name === 'ScheduleEdit' || 'scheduleId' in (route?.params ?? {}));
  const scheduleId = propScheduleId ?? (isEdit ? (route?.params as any)?.scheduleId ?? null : null);

  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties, isLoading: propertiesLoading } = useOwnerProperties();
  const user = useAuthStore((state) => state.user);

  // Lock property context at screen mount for Create
  const initialPropertyId = useMemo(() => {
    return propPropertyId ?? route.params?.propertyId ?? resolveEffectivePropertyId(selectedPropertyId, properties) ?? null;
  }, [propPropertyId, properties, route.params?.propertyId, selectedPropertyId]);

  const [lockedCreatePropertyId] = useState<number | null>(initialPropertyId);

  // Schedule detail query for edit
  const detailQuery = useOwnerSchedule(
    isEdit ? (propPropertyId ?? route.params?.propertyId ?? lockedCreatePropertyId) : null,
    scheduleId
  );

  // Authoritative property resolution:
  // In Edit mode, persisted schedule propertyId is immutable & authoritative.
  // In Create mode, locked session propertyId is authoritative.
  const effectivePropertyId = useMemo(() => {
    if (isEdit) {
      return detailQuery.data?.propertyId ?? propPropertyId ?? route.params?.propertyId ?? lockedCreatePropertyId;
    }
    return lockedCreatePropertyId;
  }, [isEdit, detailQuery.data?.propertyId, propPropertyId, route.params?.propertyId, lockedCreatePropertyId]);

  const activeProperty = useMemo(() => {
    return Array.isArray(properties) ? properties.find((p) => p.id === effectivePropertyId) : undefined;
  }, [properties, effectivePropertyId]);

  // Real Scenes scoped strictly to effective property (No N+1 queries)
  const scenesQuery = useOwnerScenes(effectivePropertyId);

  // Mutations
  const createMutation = useCreateSchedule(effectivePropertyId);
  const saveMutation = useSaveSchedule(effectivePropertyId, scheduleId);
  const mutation = isEdit ? saveMutation : createMutation;

  // Form State
  const defaultTz = useMemo(() => getDefaultTimezone(activeProperty, user), [activeProperty, user]);

  const [form, setForm] = useState<ScheduleFormState>(() => ({
    name: '',
    description: '',
    iconKey: 'clock',
    sceneId: null,
    recurrenceType: 'DAILY',
    daysOfWeek: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
    localTime: '07:00:00',
    startDate: getTodayLocalDateString(),
    hasEndDate: false,
    endDate: null,
    timezone: defaultTz,
    enabled: true,
  }));

  const initialFormRef = useRef<ScheduleFormState>(form);
  const hydrated = useRef(false);
  const isSaved = useRef(false);
  const isSubmitting = useRef(false);
  const lastVersion = useRef<number | undefined>(undefined);

  const [isDirty, setIsDirty] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modals
  const [scenePickerOpen, setScenePickerOpen] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<'START' | 'END'>('START');
  const [timezonePickerOpen, setTimezonePickerOpen] = useState(false);
  const [timezoneSearch, setTimezoneSearch] = useState('');
  const [discardModalOpen, setDiscardModalOpen] = useState(false);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const pendingExitAction = useRef<any>(null);

  // Interactive Time Picker Draft State
  const [pickerHour, setPickerHour] = useState(7);
  const [pickerMinute, setPickerMinute] = useState(0);
  const [pickerAmPm, setPickerAmPm] = useState<'AM' | 'PM'>('AM');

  // Interactive Date Picker Draft State
  const [pickerYear, setPickerYear] = useState(new Date().getFullYear());
  const [pickerMonth, setPickerMonth] = useState(new Date().getMonth() + 1);
  const [pickerDay, setPickerDay] = useState(new Date().getDate());

  // Edit Mode Hydration from Authoritative Server Data
  useEffect(() => {
    if (!isEdit || !detailQuery.data || hydrated.current) return;
    const d = detailQuery.data;
    const initialData: ScheduleFormState = {
      name: d.name ?? '',
      description: d.description ?? '',
      iconKey: d.iconKey ?? 'clock',
      sceneId: d.sceneId,
      recurrenceType: d.recurrenceType ?? 'DAILY',
      daysOfWeek: d.daysOfWeek ?? ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
      localTime: d.localTime ?? '07:00:00',
      startDate: d.startDate ?? getTodayLocalDateString(),
      hasEndDate: !!d.endDate,
      endDate: d.endDate ?? null,
      timezone: d.timezone || defaultTz,
      enabled: d.enabled ?? true,
    };
    setForm(initialData);
    initialFormRef.current = initialData;
    lastVersion.current = d.version;
    hydrated.current = true;
    setIsDirty(false);
  }, [isEdit, detailQuery.data, defaultTz]);

  // Track version concurrency changes during edit session
  useEffect(() => {
    if (
      isEdit &&
      hydrated.current &&
      detailQuery.data?.version != null &&
      lastVersion.current != null &&
      detailQuery.data.version !== lastVersion.current &&
      isDirty
    ) {
      setConflictModalOpen(true);
    }
  }, [isEdit, detailQuery.data?.version, isDirty]);

  // Dirty draft tracking helper
  const updateField = useCallback(<K extends keyof ScheduleFormState>(key: K, value: ScheduleFormState[K]) => {
    setIsDirty(true);
    setErrorMessage(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  // Dirty draft exit interception (Hardware back, header back, swipe gesture)
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
      if (!isDirty || isSaved.current) return;
      e.preventDefault();
      pendingExitAction.current = e.data.action;
      setDiscardModalOpen(true);
    });
    return unsubscribe;
  }, [navigation, isDirty]);

  // Global property change protection: if user switches property while form is dirty
  const previousPropertyIdRef = useRef<number | null>(selectedPropertyId);
  useEffect(() => {
    if (previousPropertyIdRef.current !== null && previousPropertyIdRef.current !== selectedPropertyId) {
      if (isDirty && !isSaved.current) {
        setDiscardModalOpen(true);
      }
    }
    previousPropertyIdRef.current = selectedPropertyId;
  }, [selectedPropertyId, isDirty]);

  // Selected Scene Resolution
  const selectedScene = useMemo(() => {
    if (!scenesQuery.data) return null;
    return scenesQuery.data.find((s) => s.id === form.sceneId) ?? null;
  }, [scenesQuery.data, form.sceneId]);

  // Active Icon for Hero Preview
  const ActiveBadgeIcon = useMemo(() => {
    const found = CANONICAL_ICONS.find((i) => i.key === form.iconKey);
    return found ? found.icon : Clock;
  }, [form.iconKey]);

  // Real-time Preview Timepiece parsed hero time
  const parsedHeroTime = useMemo(() => {
    if (!form.localTime) return { time: '07:00', period: 'AM' };
    const parts = form.localTime.split(':');
    let h = parseInt(parts[0] || '7', 10);
    let m = parseInt(parts[1] || '0', 10);
    if (isNaN(h)) h = 7;
    if (isNaN(m)) m = 0;
    const isPm = h >= 12;
    const displayH = h % 12 === 0 ? 12 : h % 12;
    const displayM = m < 10 ? `0${m}` : `${m}`;
    return {
      time: `${displayH < 10 ? '0' : ''}${displayH}:${displayM}`,
      period: isPm ? 'PM' : 'AM',
    };
  }, [form.localTime]);

  // Recurrence Day Active Checker for 7-Day Illuminated Ribbon
  const isDayActiveInForm = useCallback(
    (day: ScheduleDayOfWeek, recurrence: ScheduleRecurrenceType, days: ScheduleDayOfWeek[]) => {
      switch (recurrence) {
        case 'DAILY':
          return true;
        case 'WEEKDAYS':
          return ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].includes(day);
        case 'WEEKENDS':
          return ['SATURDAY', 'SUNDAY'].includes(day);
        case 'CUSTOM_DAYS':
          return days.includes(day);
        case 'ONCE':
          return false;
        default:
          return false;
      }
    },
    []
  );

  // Recurrence Timing Formatted Label
  const recurrenceTimingLabel = useMemo(() => {
    const formatted = formatLocalTimeDisplay(form.localTime);
    switch (form.recurrenceType) {
      case 'DAILY':
        return `Every Day · ${formatted}`;
      case 'WEEKDAYS':
        return `Weekdays · ${formatted}`;
      case 'WEEKENDS':
        return `Weekends · ${formatted}`;
      case 'CUSTOM_DAYS': {
        const count = form.daysOfWeek.length;
        return `${count} Day${count === 1 ? '' : 's'} / Week · ${formatted}`;
      }
      case 'ONCE':
        return `One-time · ${formatLocalDateDisplay(form.startDate)} at ${formatted}`;
      default:
        return formatted;
    }
  }, [form.recurrenceType, form.daysOfWeek, form.localTime, form.startDate]);

  // Recurrence Day Toggle (for CUSTOM_DAYS)
  const toggleCustomDay = (day: ScheduleDayOfWeek) => {
    setIsDirty(true);
    setErrorMessage(null);
    const current = form.daysOfWeek;
    if (current.includes(day)) {
      if (current.length === 1) {
        setErrorMessage('Please keep at least one day selected.');
        return;
      }
      setForm((prev) => ({
        ...prev,
        daysOfWeek: prev.daysOfWeek.filter((d) => d !== day),
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        daysOfWeek: [...prev.daysOfWeek, day],
      }));
    }
  };

  // Open Time Picker Modal
  const openTimePicker = () => {
    const parts = form.localTime.split(':');
    let h = parseInt(parts[0] || '7', 10);
    const m = parseInt(parts[1] || '0', 10);
    const isPm = h >= 12;
    if (h === 0) h = 12;
    else if (h > 12) h -= 12;

    setPickerHour(h);
    setPickerMinute(m);
    setPickerAmPm(isPm ? 'PM' : 'AM');
    setTimePickerOpen(true);
  };

  const applyTimePicker = () => {
    let h = pickerHour;
    if (pickerAmPm === 'PM' && h < 12) h += 12;
    if (pickerAmPm === 'AM' && h === 12) h = 0;
    const hh = String(h).padStart(2, '0');
    const mm = String(pickerMinute).padStart(2, '0');
    updateField('localTime', `${hh}:${mm}:00`);
    setTimePickerOpen(false);
  };

  // Open Date Picker Modal
  const openDatePicker = (target: 'START' | 'END') => {
    setDatePickerTarget(target);
    const dateStr = target === 'START' ? form.startDate : (form.endDate || form.startDate);
    const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10));
    setPickerYear(y || new Date().getFullYear());
    setPickerMonth(m || new Date().getMonth() + 1);
    setPickerDay(d || new Date().getDate());
    setDatePickerOpen(true);
  };

  const applyDatePicker = () => {
    const yyyy = String(pickerYear);
    const mm = String(pickerMonth).padStart(2, '0');
    const dd = String(pickerDay).padStart(2, '0');
    const formatted = `${yyyy}-${mm}-${dd}`;

    if (datePickerTarget === 'START') {
      updateField('startDate', formatted);
      // Validate end date if present
      if (form.hasEndDate && form.endDate && form.endDate < formatted) {
        updateField('endDate', formatted);
      }
    } else {
      if (formatted < form.startDate) {
        setErrorMessage('End date cannot be earlier than start date.');
        return;
      }
      updateField('endDate', formatted);
      updateField('hasEndDate', true);
    }
    setDatePickerOpen(false);
  };

  // Single-Flight Save Handler
  const handleSave = async () => {
    if (isSubmitting.current || mutation.isPending) return;

    // Client Validations matching backend constraints
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setErrorMessage('Please enter a schedule name.');
      return;
    }
    if (trimmedName.length > 120) {
      setErrorMessage('Schedule name cannot exceed 120 characters.');
      return;
    }
    if (form.description.length > 1000) {
      setErrorMessage('Description cannot exceed 1000 characters.');
      return;
    }
    if (!form.sceneId) {
      setErrorMessage('Please select a Scene to execute.');
      return;
    }
    if (effectivePropertyId == null) {
      setErrorMessage('No active property selected.');
      return;
    }
    if (form.recurrenceType === 'CUSTOM_DAYS' && form.daysOfWeek.length === 0) {
      setErrorMessage('Please select at least one day for custom recurrence.');
      return;
    }
    if (form.hasEndDate && form.endDate && form.endDate < form.startDate) {
      setErrorMessage('End date cannot be before start date.');
      return;
    }

    isSubmitting.current = true;
    setErrorMessage(null);

    try {
      if (isEdit) {
        if (!detailQuery.data || detailQuery.data.version == null) {
          throw new Error('Schedule version information unavailable. Please reload.');
        }
        const updatePayload: UpdateScheduleRequest = {
          propertyId: detailQuery.data.propertyId, // Strictly immutable
          sceneId: form.sceneId,
          name: trimmedName,
          description: form.description.trim() || null,
          iconKey: form.iconKey || 'clock',
          enabled: form.enabled,
          timezone: form.timezone,
          recurrenceType: form.recurrenceType,
          localTime: form.localTime,
          startDate: form.startDate,
          endDate: form.hasEndDate && form.endDate ? form.endDate : null,
          daysOfWeek: form.recurrenceType === 'CUSTOM_DAYS' ? form.daysOfWeek : [],
          version: detailQuery.data.version,
        };

        const updated = await (mutation as ReturnType<typeof useSaveSchedule>).mutateAsync(updatePayload);
        isSaved.current = true;
        setIsDirty(false);
        showFeedback({
          type: 'success',
          title: 'Schedule updated',
          subtitle: `"${updated.name}" is up to date.`,
          durationMs: 3200,
        });
        navigation.navigate('Main', { screen: 'Schedule' } as any);
      } else {
        const createPayload: CreateScheduleRequest = {
          propertyId: effectivePropertyId,
          sceneId: form.sceneId,
          name: trimmedName,
          description: form.description.trim() || null,
          iconKey: form.iconKey || 'clock',
          enabled: form.enabled,
          timezone: form.timezone,
          recurrenceType: form.recurrenceType,
          localTime: form.localTime,
          startDate: form.startDate,
          endDate: form.hasEndDate && form.endDate ? form.endDate : null,
          daysOfWeek: form.recurrenceType === 'CUSTOM_DAYS' ? form.daysOfWeek : [],
        };

        const created = await (mutation as ReturnType<typeof useCreateSchedule>).mutateAsync(createPayload);
        isSaved.current = true;
        setIsDirty(false);
        showFeedback({
          type: 'success',
          title: 'Schedule created',
          subtitle: `"${created.name}" will run as scheduled.`,
          durationMs: 3200,
        });
        navigation.navigate('Main', { screen: 'Schedule' } as any);
      }
    } catch (err: unknown) {
      isSubmitting.current = false;
      const res = (err as any)?.response;
      const status = res?.status ?? (err as any)?.statusCode;
      const errorCode = res?.data?.errorCode;
      if (status === 409 || errorCode === 'SCHEDULE_VERSION_CONFLICT') {
        setConflictModalOpen(true);
        return;
      }
      const friendly = mapScheduleError(err);
      setErrorMessage(friendly);
      showFeedback({
        type: 'error',
        title: 'Could not save schedule',
        subtitle: friendly,
        durationMs: 4000,
      });
    } finally {
      isSubmitting.current = false;
    }
  };

  // Reload authoritative schedule after 409 conflict
  const handleReloadLatest = async () => {
    setConflictModalOpen(false);
    try {
      const res = await detailQuery.refetch();
      if (res.data) {
        const d = res.data;
        setForm({
          name: d.name ?? '',
          description: d.description ?? '',
          iconKey: d.iconKey ?? 'clock',
          sceneId: d.sceneId,
          recurrenceType: d.recurrenceType ?? 'DAILY',
          daysOfWeek: d.daysOfWeek ?? ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
          localTime: d.localTime ?? '07:00:00',
          startDate: d.startDate ?? getTodayLocalDateString(),
          hasEndDate: !!d.endDate,
          endDate: d.endDate ?? null,
          timezone: d.timezone || defaultTz,
          enabled: d.enabled ?? true,
        });
        lastVersion.current = d.version;
        setIsDirty(false);
        setErrorMessage(null);
        showFeedback({
          type: 'info',
          title: 'Schedule reloaded',
          subtitle: 'Latest server version applied.',
          durationMs: 3000,
        });
      }
    } catch {
      setErrorMessage('Could not reload schedule. Please check your connection.');
    }
  };

  // Discard changes & confirm exit
  const handleConfirmDiscard = () => {
    setDiscardModalOpen(false);
    isSaved.current = true;
    setIsDirty(false);
    if (pendingExitAction.current) {
      navigation.dispatch(pendingExitAction.current);
      pendingExitAction.current = null;
    } else {
      navigation.goBack();
    }
  };

  // Filtered Timezones for modal
  const filteredTimezones = useMemo(() => {
    if (!timezoneSearch.trim()) return IANA_TIMEZONES;
    const query = timezoneSearch.toLowerCase();
    return IANA_TIMEZONES.filter(
      (tz) => tz.label.toLowerCase().includes(query) || tz.id.toLowerCase().includes(query)
    );
  }, [timezoneSearch]);

  // Loading skeleton for Edit hydration
  if (isEdit && detailQuery.isLoading) {
    return (
      <View style={styles.loadingRoot}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backCircleBtn}>
            <ArrowLeft size={20} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Edit Schedule</Text>
          <View style={{ width: 44 }} />
        </View>
        <View style={styles.skeletonContainer}>
          <CasaSkeleton width="100%" height={140} borderRadius={20} />
          <CasaSkeleton width="100%" height={90} borderRadius={20} />
          <CasaSkeleton width="100%" height={180} borderRadius={20} />
        </View>
      </View>
    );
  }

  // Error loading schedule detail
  if (isEdit && detailQuery.isError) {
    return (
      <View style={styles.loadingRoot}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backCircleBtn}>
            <ArrowLeft size={20} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Edit Schedule</Text>
          <View style={{ width: 44 }} />
        </View>
        <CasaErrorState
          title="Schedule couldn't be loaded."
          message="Please check your connection and try again."
          onRetry={() => void detailQuery.refetch()}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* 1. TOP APP BAR */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => {
            if (isDirty && !isSaved.current) {
              setDiscardModalOpen(true);
            } else {
              navigation.goBack();
            }
          }}
          style={styles.backCircleBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          testID="schedule-form-back-btn"
        >
          <ArrowLeft size={20} color="#111827" />
        </TouchableOpacity>

        <Text style={styles.navTitle} numberOfLines={1}>
          {isEdit ? 'Edit Schedule' : 'Create Schedule'}
        </Text>

        <TouchableOpacity
          onPress={() => void handleSave()}
          disabled={mutation.isPending}
          style={[styles.savePill, mutation.isPending && styles.savePillDisabled]}
          accessibilityRole="button"
          accessibilityLabel="Save Schedule"
          testID="schedule-form-save-btn"
        >
          {mutation.isPending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.savePillText}>Save</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 2. SCROLLABLE FORM CONTENT */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Error Banner */}
        {errorMessage ? (
          <View style={styles.errorBanner} testID="schedule-form-error">
            <CircleAlert size={18} color="#EF4444" />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {/* 3. FLAGSHIP TIMEPIECE LIVE PREVIEW CARD */}
        <View style={styles.flagshipHeroCard}>
          {/* Ambient Background Watermark Dial */}
          <View pointerEvents="none" style={styles.cardWatermark}>
            <Clock size={110} color="#FF5A0A" strokeWidth={1} style={{ opacity: 0.045 }} />
          </View>

          {/* Top Row: Icon Aura, Title & Live/Paused Pill, CasaToggle */}
          <View style={styles.heroTopRow}>
            <View style={styles.heroAuraIcon}>
              <View style={styles.heroInnerIcon}>
                <ActiveBadgeIcon size={20} color="#FF5A0A" strokeWidth={2.2} />
              </View>
            </View>

            <View style={styles.heroNameCol}>
              <View style={styles.heroNameRow}>
                <Text style={styles.heroScheduleName} numberOfLines={1}>
                  {form.name.trim() || (isEdit ? 'Scheduled Routine' : 'New Schedule')}
                </Text>
                {form.enabled ? (
                  <View style={styles.heroLivePill}>
                    <View style={styles.heroLiveDot} />
                    <Text style={styles.heroLiveText}>LIVE</Text>
                  </View>
                ) : (
                  <View style={styles.heroPausedPill}>
                    <Text style={styles.heroPausedText}>PAUSED</Text>
                  </View>
                )}
              </View>
              <Text style={styles.heroTimezoneSub} numberOfLines={1}>
                {form.timezone}
              </Text>
            </View>

            <View style={styles.heroToggleSlot}>
              <CasaToggle
                value={form.enabled}
                onValueChange={(val) => updateField('enabled', val)}
                accessibilityLabel="Schedule enabled toggle"
                testID="schedule-form-active-toggle"
              />
            </View>
          </View>

          {/* Hero Digital Clock & Period Pill & Recurrence Pill */}
          <View style={styles.heroClockRow}>
            <View style={styles.heroClockGroup}>
              <Text style={[styles.heroClockDigits, !form.enabled && styles.heroClockDigitsDisabled]}>
                {parsedHeroTime.time}
              </Text>
              {parsedHeroTime.period ? (
                <View style={styles.heroPeriodPill}>
                  <Text style={styles.heroPeriodText}>{parsedHeroTime.period}</Text>
                </View>
              ) : null}
            </View>

            {/* Recurrence Timing Pill */}
            <View style={styles.heroTimingPill}>
              <Repeat size={11} color="#FF5A0A" strokeWidth={2.4} />
              <Text style={styles.heroTimingPillText}>
                {recurrenceTimingLabel}
              </Text>
            </View>
          </View>

          {/* 7-DAY ILLUMINATED REPEAT TRACK */}
          <View style={styles.heroWeekTrack}>
            {WEEK_DAYS.map((day) => {
              const active = isDayActiveInForm(day.key, form.recurrenceType, form.daysOfWeek);
              const highlighted = active && form.enabled;
              return (
                <View
                  key={day.key}
                  style={[
                    styles.heroDayDot,
                    highlighted
                      ? styles.heroDayDotActive
                      : active
                      ? styles.heroDayDotMuted
                      : styles.heroDayDotInactive,
                  ]}
                >
                  <Text
                    style={[
                      styles.heroDayText,
                      active ? styles.heroDayTextActive : styles.heroDayTextInactive,
                    ]}
                  >
                    {day.short}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Target Scene Stage: THEN (MATCHING AUTOMATION WORKFLOW UX) */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setScenePickerOpen(true)}
            style={styles.heroSceneBanner}
          >
            <View style={styles.stageRow}>
              <View style={styles.actionBadge}>
                <Sparkles size={11} color="#FF5A0A" strokeWidth={2.4} />
                <Text style={styles.actionBadgeText}>THEN</Text>
              </View>
              <Text style={styles.actionText} numberOfLines={1}>
                {selectedScene ? `Runs "${selectedScene.name}"` : 'Tap to link an ambient Scene'}
              </Text>
            </View>
            <ChevronRight size={16} color="#9CA3AF" />
          </TouchableOpacity>
        </View>

        {/* SECTION 1: SCHEDULE DETAILS */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Schedule Details</Text>

          <View style={styles.cardContainer}>
            {/* Schedule Name */}
            <View style={styles.inputRow}>
              <TextInput
                value={form.name}
                onChangeText={(val) => updateField('name', val)}
                placeholder="e.g. Good Night, Sunrise Routine"
                placeholderTextColor="#9CA3AF"
                style={styles.textInput}
                maxLength={120}
                testID="schedule-name-input"
              />
              {form.name.length > 0 && (
                <TouchableOpacity
                  onPress={() => updateField('name', '')}
                  style={styles.clearBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={14} color="#6B7280" />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.cardDivider} />

            {/* Icon Key Selector (Canonical Icons) */}
            <View style={styles.iconSelectorRow}>
              <Text style={styles.fieldLabel}>Badge Icon</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.iconChipList}>
                {CANONICAL_ICONS.map((item) => {
                  const IconComp = item.icon;
                  const isSelected = form.iconKey === item.key;
                  return (
                    <TouchableOpacity
                      key={item.key}
                      onPress={() => updateField('iconKey', item.key)}
                      style={[styles.iconChip, isSelected && styles.iconChipSelected]}
                      accessibilityRole="button"
                      accessibilityLabel={`Icon ${item.label}`}
                    >
                      <IconComp
                        size={18}
                        color={isSelected ? '#FF5A0A' : '#6B7280'}
                        strokeWidth={isSelected ? 2.4 : 1.8}
                      />
                      <Text style={[styles.iconChipText, isSelected && styles.iconChipTextSelected]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.cardDivider} />

            {/* Execution Notes / Description (Max 1000) */}
            <View style={styles.notesWrap}>
              <View style={styles.notesHeader}>
                <Text style={styles.fieldLabel}>Execution Notes (Optional)</Text>
                <Text style={styles.charCountText}>{form.description.length}/1000</Text>
              </View>
              <TextInput
                value={form.description}
                onChangeText={(val) => updateField('description', val)}
                placeholder="Notes on ambient behavior, doors, or lighting..."
                placeholderTextColor="#9CA3AF"
                style={styles.notesInput}
                multiline
                numberOfLines={3}
                maxLength={1000}
                testID="schedule-description-input"
              />
            </View>
          </View>
        </View>

        {/* SECTION 2: LINKED SCENE (REQUIRED) */}
        <View style={styles.sectionWrap}>
          <View style={styles.sectionHeadingRow}>
            <Text style={styles.sectionHeading}>Linked Scene</Text>
            {selectedScene ? (
              <View style={styles.actionCountPill}>
                <Text style={styles.actionCountText}>
                  {selectedScene.actionCount ?? 0} {(selectedScene.actionCount ?? 0) === 1 ? 'Action' : 'Actions'}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sectionSubHeading}>
            The coordinated ambient scene triggered by this schedule
          </Text>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setScenePickerOpen(true)}
            style={styles.cardContainer}
            accessibilityRole="button"
            accessibilityLabel="Choose scene"
            testID="schedule-scene-picker-btn"
          >
            <View style={styles.sceneRow}>
              <View style={styles.actionBadgeLarge}>
                <Sparkles size={14} color="#FF5A0A" strokeWidth={2.4} />
                <Text style={styles.actionBadgeLargeText}>THEN</Text>
              </View>
              <View style={styles.sceneTextCol}>
                <Text style={styles.cardRowTitle}>
                  {selectedScene ? selectedScene.name : 'Select a Scene'}
                </Text>
                <Text style={styles.cardRowSubtitle}>
                  {selectedScene
                    ? `Runs ${selectedScene.actionCount ?? 0} coordinated actions`
                    : 'Choose from scenes on this property'}
                </Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </View>
          </TouchableOpacity>
        </View>

        {/* SECTION 3: RECURRENCE & TIMING */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Recurrence & Timing</Text>

          {/* Recurrence Types Segment Grid */}
          <View style={styles.recurrenceGrid}>
            {RECURRENCE_OPTIONS.map((opt) => {
              const active = form.recurrenceType === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  activeOpacity={0.7}
                  onPress={() => updateField('recurrenceType', opt.key)}
                  style={[styles.recurrenceOptionCard, active && styles.recurrenceOptionCardActive]}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  testID={`schedule-recurrence-${opt.key.toLowerCase()}`}
                >
                  <View style={styles.recurrenceCardHeader}>
                    <Text style={[styles.recurrenceLabel, active && styles.recurrenceLabelActive]}>
                      {opt.label}
                    </Text>
                    <View style={[styles.radioCircle, active && styles.radioCircleActive]}>
                      {active && <View style={styles.radioDot} />}
                    </View>
                  </View>
                  <Text style={[styles.recurrenceSub, active && styles.recurrenceSubActive]}>
                    {opt.subtitle}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* DYNAMIC FIELD VISIBILITY: 7-DAY SELECTOR (ONLY FOR CUSTOM_DAYS) */}
          {form.recurrenceType === 'CUSTOM_DAYS' && (
            <View style={[styles.cardContainer, { marginTop: 12 }]} testID="schedule-custom-days-container">
              <Text style={styles.fieldLabel}>Select Repeat Days</Text>
              <View style={styles.weekDaysRow}>
                {WEEK_DAYS.map((day) => {
                  const isDaySelected = form.daysOfWeek.includes(day.key);
                  return (
                    <TouchableOpacity
                      key={day.key}
                      activeOpacity={0.7}
                      onPress={() => toggleCustomDay(day.key)}
                      style={[styles.dayPillBtn, isDaySelected && styles.dayPillBtnActive]}
                      accessibilityRole="button"
                      accessibilityLabel={`Toggle ${day.label}`}
                      testID={`schedule-day-${day.key.toLowerCase()}`}
                    >
                      <Text style={[styles.dayPillLabel, isDaySelected && styles.dayPillLabelActive]}>
                        {day.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* TIME & TIMEZONE CARD */}
          <View style={[styles.cardContainer, { marginTop: 12 }]}>
            {/* Time Picker Row */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={openTimePicker}
              style={styles.settingRow}
              accessibilityRole="button"
              accessibilityLabel="Execution time"
              testID="schedule-time-picker-btn"
            >
              <View style={[styles.settingIconBadge, { backgroundColor: '#FFF4ED' }]}>
                <Clock size={20} color="#FF5A0A" />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>Execution Time</Text>
                <Text style={styles.cardRowSubtitle}>
                  {formatLocalTimeDisplay(form.localTime)}
                </Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </TouchableOpacity>

            <View style={styles.cardDivider} />

            {/* Timezone Row */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                setTimezoneSearch('');
                setTimezonePickerOpen(true);
              }}
              style={styles.settingRow}
              accessibilityRole="button"
              accessibilityLabel="Timezone"
              testID="schedule-timezone-picker-btn"
            >
              <View style={[styles.settingIconBadge, { backgroundColor: '#EFF6FF' }]}>
                <Calendar size={20} color="#3B82F6" />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>Timezone</Text>
                <Text style={styles.cardRowSubtitle} numberOfLines={1}>
                  {form.timezone}
                </Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </TouchableOpacity>
          </View>

          {/* DATES CARD (START DATE & OPTIONAL END DATE) */}
          <View style={[styles.cardContainer, { marginTop: 12 }]}>
            {/* Start Date */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => openDatePicker('START')}
              style={styles.settingRow}
              accessibilityRole="button"
              accessibilityLabel="Start date"
              testID="schedule-start-date-btn"
            >
              <View style={[styles.settingIconBadge, { backgroundColor: '#ECFDF5' }]}>
                <CalendarDays size={20} color="#10B981" />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>
                  {form.recurrenceType === 'ONCE' ? 'Run Date' : 'Start Date'}
                </Text>
                <Text style={styles.cardRowSubtitle}>
                  {formatLocalDateDisplay(form.startDate)}
                </Text>
              </View>
              <ChevronRight size={20} color="#9CA3AF" />
            </TouchableOpacity>

            {/* End Date (Only for recurring schedules) */}
            {form.recurrenceType !== 'ONCE' && (
              <>
                <View style={styles.cardDivider} />
                <View style={styles.settingRow}>
                  <View style={[styles.settingIconBadge, { backgroundColor: '#F3F4F6' }]}>
                    <Calendar size={20} color="#6B7280" />
                  </View>
                  <View style={styles.settingTextCol}>
                    <Text style={styles.cardRowTitle}>Set End Date</Text>
                    <Text style={styles.cardRowSubtitle}>
                      {form.hasEndDate && form.endDate
                        ? formatLocalDateDisplay(form.endDate)
                        : 'Runs indefinitely'}
                    </Text>
                  </View>
                  <CasaToggle
                    value={form.hasEndDate}
                    onValueChange={(val) => {
                      updateField('hasEndDate', val);
                      if (val && !form.endDate) {
                        updateField('endDate', form.startDate);
                      }
                    }}
                    accessibilityLabel="Toggle end date"
                    testID="schedule-has-end-date-toggle"
                  />
                </View>

                {form.hasEndDate && (
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => openDatePicker('END')}
                    style={[styles.settingRow, { paddingTop: 4 }]}
                    testID="schedule-end-date-btn"
                  >
                    <View style={{ width: 40 }} />
                    <View style={styles.settingTextCol}>
                      <Text style={[styles.cardRowTitle, { fontSize: 13, color: '#4B5563' }]}>
                        Choose End Date
                      </Text>
                      <Text style={styles.cardRowSubtitle}>
                        {formatLocalDateDisplay(form.endDate)}
                      </Text>
                    </View>
                    <ChevronRight size={18} color="#9CA3AF" />
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
        </View>

        {/* SECTION 4: SCHEDULE STATUS */}
        <View style={styles.sectionWrap}>
          <Text style={styles.sectionHeading}>Schedule Status</Text>
          <View style={styles.cardContainer}>
            <View style={styles.settingRow}>
              <View
                style={[
                  styles.statusDotLarge,
                  { backgroundColor: form.enabled ? '#10B981' : '#9CA3AF' },
                ]}
              />
              <View style={styles.settingTextCol}>
                <Text style={styles.cardRowTitle}>
                  {form.enabled ? 'Active' : 'Disabled'}
                </Text>
                <Text style={styles.cardRowSubtitle}>
                  {form.enabled
                    ? 'Schedule is enabled and will run as planned.'
                    : 'Schedule is paused and will not trigger.'}
                </Text>
              </View>
              <CasaToggle
                value={form.enabled}
                onValueChange={(val) => updateField('enabled', val)}
                accessibilityLabel="Schedule status toggle"
                testID="schedule-status-toggle"
              />
            </View>
          </View>
        </View>

        {/* PRIMARY CTA SAVE BUTTON */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => void handleSave()}
          disabled={mutation.isPending}
          style={[styles.mainSaveBtn, mutation.isPending && styles.mainSaveBtnDisabled]}
          accessibilityRole="button"
          accessibilityLabel="Save Schedule"
          testID="schedule-bottom-save-btn"
        >
          {mutation.isPending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.mainSaveBtnText}>
              {isEdit ? 'Save Changes' : 'Create Schedule'}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>

      {/* 4. FLOATING BOTTOM NAVIGATION */}
      <CasaBottomNavigation
        activeKey="Schedule"
        onSelect={(key) =>
          navigation.navigate('Main', {
            screen: key as any,
          })
        }
      />

      {/* MODAL 1: SCENE PICKER (NO N+1 REQUESTS) */}
      <Modal
        visible={scenePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setScenePickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheetContainer, { maxHeight: '85%' }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetEyebrow}>LINKED SCENE</Text>
                <Text style={styles.sheetTitle}>Choose a Scene</Text>
                <Text style={styles.sheetSubtitle}>
                  Select the ambient scene that runs at the scheduled time.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setScenePickerOpen(false)}
                style={styles.closeBtn}
                accessibilityLabel="Close Scene Picker"
              >
                <X size={20} color="#111827" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
              {scenesQuery.isLoading ? (
                <View style={{ gap: 10, paddingVertical: 12 }}>
                  <CasaSkeleton width="100%" height={72} borderRadius={16} />
                  <CasaSkeleton width="100%" height={72} borderRadius={16} />
                  <CasaSkeleton width="100%" height={72} borderRadius={16} />
                </View>
              ) : !scenesQuery.data || scenesQuery.data.length === 0 ? (
                <View style={styles.emptyNotice}>
                  <Text style={styles.emptyNoticeTitle}>No Scenes Available</Text>
                  <Text style={styles.emptyNoticeSub}>
                    Create a Scene on this property before scheduling it.
                  </Text>
                </View>
              ) : (
                scenesQuery.data.map((scene: SceneSummaryDto) => {
                  const isSelected = form.sceneId === scene.id;
                  return (
                    <TouchableOpacity
                      key={scene.id}
                      activeOpacity={0.8}
                      onPress={() => {
                        updateField('sceneId', scene.id);
                        if (!form.name.trim()) {
                          updateField('name', scene.name);
                        }
                        setScenePickerOpen(false);
                      }}
                      style={[styles.sceneCardItem, isSelected && styles.sceneCardItemSelected]}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${scene.name}`}
                      testID={`scene-option-${scene.id}`}
                    >
                      <View style={styles.sceneCardBadge}>
                        <Sparkles size={20} color={isSelected ? '#FF5A0A' : '#6B7280'} />
                      </View>
                      <View style={styles.sceneCardTextCol}>
                        <View style={styles.sceneCardTitleRow}>
                          <Text style={styles.sceneCardTitle}>{scene.name}</Text>
                          <View style={styles.actionCountPill}>
                            <Text style={styles.actionCountText}>
                              {scene.actionCount ?? 0} Actions
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.sceneCardSubtitle}>
                          {scene.active ? 'Active · Coordinated' : 'Disabled'}
                        </Text>
                      </View>
                      <View style={[styles.radioCircle, isSelected && styles.radioCircleActive]}>
                        {isSelected && <View style={styles.radioDot} />}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: INTERACTIVE TIME PICKER */}
      <Modal
        visible={timePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTimePickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogContainer}>
            <Text style={styles.dialogEyebrow}>SET EXECUTION TIME</Text>
            <Text style={styles.dialogTitle}>Choose Time</Text>

            {/* Time Controls */}
            <View style={styles.timePickerRow}>
              {/* Hour Column */}
              <View style={styles.timeUnitCol}>
                <Text style={styles.timeUnitLabel}>HOUR</Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    onPress={() => setPickerHour((h) => (h <= 1 ? 12 : h - 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.timeUnitValue}>
                    {String(pickerHour).padStart(2, '0')}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setPickerHour((h) => (h >= 12 ? 1 : h + 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={styles.timeColon}>:</Text>

              {/* Minute Column */}
              <View style={styles.timeUnitCol}>
                <Text style={styles.timeUnitLabel}>MINUTE</Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    onPress={() => setPickerMinute((m) => (m <= 0 ? 55 : m - 5))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.timeUnitValue}>
                    {String(pickerMinute).padStart(2, '0')}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setPickerMinute((m) => (m >= 55 ? 0 : m + 5))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* AM/PM Toggle */}
              <View style={styles.ampmCol}>
                <TouchableOpacity
                  onPress={() => setPickerAmPm('AM')}
                  style={[styles.ampmBtn, pickerAmPm === 'AM' && styles.ampmBtnActive]}
                >
                  <Text style={[styles.ampmText, pickerAmPm === 'AM' && styles.ampmTextActive]}>
                    AM
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setPickerAmPm('PM')}
                  style={[styles.ampmBtn, pickerAmPm === 'PM' && styles.ampmBtnActive]}
                >
                  <Text style={[styles.ampmText, pickerAmPm === 'PM' && styles.ampmTextActive]}>
                    PM
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Dialog Action Buttons */}
            <View style={styles.dialogActionsRow}>
              <TouchableOpacity
                onPress={() => setTimePickerOpen(false)}
                style={styles.dialogCancelBtn}
              >
                <Text style={styles.dialogCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={applyTimePicker}
                style={styles.dialogApplyBtn}
                testID="apply-time-picker-btn"
              >
                <Text style={styles.dialogApplyText}>Apply Time</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: INTERACTIVE DATE PICKER */}
      <Modal
        visible={datePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDatePickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogContainer}>
            <Text style={styles.dialogEyebrow}>
              {datePickerTarget === 'START' ? 'SCHEDULE START DATE' : 'SCHEDULE END DATE'}
            </Text>
            <Text style={styles.dialogTitle}>Select Date</Text>

            {/* Quick Preset Buttons */}
            <View style={styles.datePresetsRow}>
              <TouchableOpacity
                onPress={() => {
                  const now = new Date();
                  setPickerYear(now.getFullYear());
                  setPickerMonth(now.getMonth() + 1);
                  setPickerDay(now.getDate());
                }}
                style={styles.datePresetChip}
              >
                <Text style={styles.datePresetText}>Today</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const tomorrow = new Date();
                  tomorrow.setDate(tomorrow.getDate() + 1);
                  setPickerYear(tomorrow.getFullYear());
                  setPickerMonth(tomorrow.getMonth() + 1);
                  setPickerDay(tomorrow.getDate());
                }}
                style={styles.datePresetChip}
              >
                <Text style={styles.datePresetText}>Tomorrow</Text>
              </TouchableOpacity>
            </View>

            {/* Steppers for Year, Month, Day */}
            <View style={styles.dateStepperContainer}>
              {/* Month */}
              <View style={styles.dateStepperCol}>
                <Text style={styles.timeUnitLabel}>MONTH</Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    onPress={() => setPickerMonth((m) => (m <= 1 ? 12 : m - 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.timeUnitValue}>{String(pickerMonth).padStart(2, '0')}</Text>
                  <TouchableOpacity
                    onPress={() => setPickerMonth((m) => (m >= 12 ? 1 : m + 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Day */}
              <View style={styles.dateStepperCol}>
                <Text style={styles.timeUnitLabel}>DAY</Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    onPress={() => setPickerDay((d) => (d <= 1 ? 31 : d - 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.timeUnitValue}>{String(pickerDay).padStart(2, '0')}</Text>
                  <TouchableOpacity
                    onPress={() => setPickerDay((d) => (d >= 31 ? 1 : d + 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Year */}
              <View style={styles.dateStepperCol}>
                <Text style={styles.timeUnitLabel}>YEAR</Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    onPress={() => setPickerYear((y) => Math.max(2025, y - 1))}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={[styles.timeUnitValue, { fontSize: 16 }]}>{pickerYear}</Text>
                  <TouchableOpacity
                    onPress={() => setPickerYear((y) => y + 1)}
                    style={styles.stepperBtn}
                  >
                    <Text style={styles.stepperBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Dialog Actions */}
            <View style={styles.dialogActionsRow}>
              <TouchableOpacity
                onPress={() => setDatePickerOpen(false)}
                style={styles.dialogCancelBtn}
              >
                <Text style={styles.dialogCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={applyDatePicker}
                style={styles.dialogApplyBtn}
                testID="apply-date-picker-btn"
              >
                <Text style={styles.dialogApplyText}>Apply Date</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 4: TIMEZONE SELECTOR WITH VALID IANA ZONES */}
      <Modal
        visible={timezonePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTimezonePickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheetContainer, { maxHeight: '80%' }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetEyebrow}>IANA TIMEZONE</Text>
                <Text style={styles.sheetTitle}>Select Timezone</Text>
                <Text style={styles.sheetSubtitle}>
                  Ensures triggers fire at the authoritative property hour.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setTimezonePickerOpen(false)}
                style={styles.closeBtn}
              >
                <X size={20} color="#111827" />
              </TouchableOpacity>
            </View>

            {/* Search Input */}
            <View style={styles.searchBarRow}>
              <Search size={18} color="#9CA3AF" />
              <TextInput
                value={timezoneSearch}
                onChangeText={setTimezoneSearch}
                placeholder="Search city or zone (e.g. Casablanca, Paris)"
                placeholderTextColor="#9CA3AF"
                style={styles.searchInput}
              />
              {timezoneSearch.length > 0 && (
                <TouchableOpacity onPress={() => setTimezoneSearch('')}>
                  <X size={16} color="#9CA3AF" />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
              {filteredTimezones.map((tz) => {
                const isSelected = form.timezone === tz.id;
                return (
                  <TouchableOpacity
                    key={tz.id}
                    activeOpacity={0.7}
                    onPress={() => {
                      updateField('timezone', tz.id);
                      setTimezonePickerOpen(false);
                    }}
                    style={[styles.tzItemCard, isSelected && styles.tzItemCardSelected]}
                    accessibilityRole="button"
                    accessibilityLabel={tz.label}
                    testID={`tz-option-${tz.id}`}
                  >
                    <View style={styles.tzTextCol}>
                      <Text style={styles.tzLabel}>{tz.label}</Text>
                      <Text style={styles.tzId}>{tz.id}</Text>
                    </View>
                    {isSelected && <Check size={18} color="#FF5A0A" strokeWidth={2.4} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 5: DIRTY DRAFT CONFIRMATION (DISCARD CHANGES) */}
      <Modal
        visible={discardModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDiscardModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogContainer} testID="schedule-discard-modal">
            <View style={styles.warningIconBadge}>
              <CircleAlert size={28} color="#EF4444" strokeWidth={2} />
            </View>
            <Text style={styles.confirmDialogTitle}>Discard unsaved changes?</Text>
            <Text style={styles.confirmDialogSub}>
              Any changes you made to this schedule will be discarded.
            </Text>

            <View style={styles.confirmActionsRow}>
              <TouchableOpacity
                onPress={() => setDiscardModalOpen(false)}
                style={styles.confirmCancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Keep Editing"
              >
                <Text style={styles.confirmCancelText}>Keep Editing</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmDiscard}
                style={styles.confirmDiscardBtn}
                accessibilityRole="button"
                accessibilityLabel="Discard Changes"
                testID="schedule-confirm-discard-btn"
              >
                <Text style={styles.confirmDiscardText}>Discard</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 6: VERSION CONFLICT HANDLING (409) */}
      <Modal
        visible={conflictModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConflictModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.dialogContainer} testID="schedule-version-conflict-modal">
            <View style={[styles.warningIconBadge, { backgroundColor: '#FEF3C7' }]}>
              <RefreshCw size={28} color="#D97706" strokeWidth={2} />
            </View>
            <Text style={styles.confirmDialogTitle}>Schedule Updated Elsewhere</Text>
            <Text style={styles.confirmDialogSub}>
              This schedule was updated on another device or by another manager.
              Would you like to reload the latest version?
            </Text>

            <View style={styles.confirmActionsRow}>
              <TouchableOpacity
                onPress={() => setConflictModalOpen(false)}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Keep My Draft</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleReloadLatest()}
                style={[styles.confirmDiscardBtn, { backgroundColor: '#FF5A0A' }]}
                testID="schedule-reload-latest-btn"
              >
                <Text style={styles.confirmDiscardText}>Reload Latest</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  loadingRoot: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  skeletonContainer: {
    padding: 20,
    gap: 16,
  },

  // TOP BAR
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F2F4',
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
    paddingHorizontal: 20,
    borderRadius: 19,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 72,
    ...shadows.subtle,
  },
  savePillDisabled: {
    opacity: 0.5,
  },
  savePillText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // SCROLL CONTENT
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 130, // Clears floating bottom navigation
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#DC2626',
    lineHeight: 18,
  },

  // FLAGSHIP TIMEPIECE LIVE PREVIEW CARD
  flagshipHeroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    marginBottom: 22,
    position: 'relative',
    overflow: 'hidden',
    ...shadows.card,
  },
  cardWatermark: {
    position: 'absolute',
    top: -12,
    right: 28,
    zIndex: 0,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    zIndex: 1,
  },
  heroAuraIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FFF4ED',
    borderWidth: 1.5,
    borderColor: '#FED7AA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInnerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFF0E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroNameCol: {
    flex: 1,
    minWidth: 0,
  },
  heroNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroScheduleName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    flexShrink: 1,
  },
  heroLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  heroLiveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#10B981',
  },
  heroLiveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#059669',
    letterSpacing: 0.5,
  },
  heroPausedPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  heroPausedText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.4,
  },
  heroTimezoneSub: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  heroToggleSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Hero Clock & Recurrence
  heroClockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    zIndex: 1,
  },
  heroClockGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  heroClockDigits: {
    fontSize: 28,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.5,
  },
  heroClockDigitsDisabled: {
    color: '#94A3B8',
  },
  heroPeriodPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  heroPeriodText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FF5A0A',
  },
  heroTimingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  heroTimingPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF5A0A',
  },

  // 7-Day Illuminated Repeat Track
  heroWeekTrack: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    zIndex: 1,
  },
  heroDayDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroDayDotActive: {
    backgroundColor: '#FF5A0A',
    shadowColor: '#FF5A0A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
  },
  heroDayDotMuted: {
    backgroundColor: '#CBD5E1',
  },
  heroDayDotInactive: {
    backgroundColor: '#F1F5F9',
  },
  heroDayText: {
    fontSize: 12,
    fontWeight: '700',
  },
  heroDayTextActive: {
    color: '#FFFFFF',
  },
  heroDayTextInactive: {
    color: '#94A3B8',
  },

  // Target Scene Banner (Matching Automation THEN stage)
  heroSceneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    justifyContent: 'space-between',
    marginTop: 10,
    backgroundColor: '#FFF7ED',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#FFEDD5',
    zIndex: 1,
  },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  actionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FFE2D1',
    borderWidth: 1,
    borderColor: 'rgba(255, 90, 10, 0.2)',
  },
  actionBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FF5A0A',
    letterSpacing: 0.4,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
    flex: 1,
  },
  actionBadgeLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  actionBadgeLargeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FF5A0A',
    letterSpacing: 0.5,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    marginLeft: 2,
  },
  actionCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  actionCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF5A0A',
  },

  // SECTIONS
  sectionWrap: {
    marginBottom: 22,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 4,
    marginLeft: 2,
  },
  sectionSubHeading: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 10,
    marginLeft: 2,
  },

  // CARDS
  cardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    ...shadows.card,
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#F1F2F4',
    marginVertical: 14,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },

  // INPUTS
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 14,
    height: 48,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  clearBtn: {
    padding: 4,
  },

  // ICON SELECTOR
  iconSelectorRow: {
    gap: 6,
  },
  iconChipList: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  iconChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  iconChipSelected: {
    backgroundColor: '#FFF4ED',
    borderColor: '#FF5A0A',
  },
  iconChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  iconChipTextSelected: {
    color: '#FF5A0A',
    fontWeight: '700',
  },

  // NOTES INPUT
  notesWrap: {
    gap: 6,
  },
  notesHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  charCountText: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  notesInput: {
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    fontSize: 13,
    color: '#111827',
    textAlignVertical: 'top',
    minHeight: 70,
  },

  // SCENE ROW
  sceneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sceneBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sceneTextCol: {
    flex: 1,
    minWidth: 0,
  },
  cardRowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  cardRowSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },

  // RECURRENCE GRID
  recurrenceGrid: {
    gap: 8,
  },
  recurrenceOptionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E6E8EC',
    ...shadows.subtle,
  },
  recurrenceOptionCardActive: {
    borderColor: '#FF5A0A',
    backgroundColor: '#FFFBF9',
  },
  recurrenceCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recurrenceLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1F2937',
  },
  recurrenceLabelActive: {
    color: '#FF5A0A',
  },
  recurrenceSub: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  recurrenceSubActive: {
    color: '#C2410C',
  },

  // RADIO BUTTONS
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.8,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: {
    borderColor: '#FF5A0A',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FF5A0A',
  },

  // 7-DAY PILL SELECTOR (CUSTOM_DAYS)
  weekDaysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: 6,
  },
  dayPillBtn: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  dayPillBtnActive: {
    backgroundColor: '#FF5A0A',
    borderColor: '#FF5A0A',
  },
  dayPillLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4B5563',
  },
  dayPillLabelActive: {
    color: '#FFFFFF',
  },

  // SETTING ROWS (TIME, TIMEZONE, DATES)
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  settingIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingTextCol: {
    flex: 1,
    minWidth: 0,
  },
  statusDotLarge: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginHorizontal: 14,
  },

  // PRIMARY CTA BUTTON
  mainSaveBtn: {
    height: 52,
    borderRadius: 18,
    backgroundColor: '#FF5A0A',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    marginBottom: 24,
    ...shadows.card,
  },
  mainSaveBtnDisabled: {
    opacity: 0.5,
  },
  mainSaveBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },

  // MODAL SHEETS & DIALOGS
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 40,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FF5A0A',
    letterSpacing: 0.8,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  sheetSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetList: {
    gap: 8,
    paddingBottom: 20,
  },

  // SCENE PICKER ITEMS
  sceneCardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  sceneCardItemSelected: {
    backgroundColor: '#FFFBF9',
    borderColor: '#FF5A0A',
  },
  sceneCardBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  sceneCardTextCol: {
    flex: 1,
    minWidth: 0,
  },
  sceneCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sceneCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  sceneCardSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  emptyNotice: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyNoticeTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2937',
  },
  emptyNoticeSub: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 4,
    textAlign: 'center',
  },

  // TIME & DATE PICKER DIALOGS
  dialogContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    marginHorizontal: 20,
    marginBottom: 'auto',
    marginTop: 'auto',
    padding: 22,
    ...shadows.card,
  },
  dialogEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FF5A0A',
    letterSpacing: 0.8,
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
    marginBottom: 16,
  },
  timePickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  timeUnitCol: {
    alignItems: 'center',
    gap: 6,
  },
  timeUnitLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF',
    letterSpacing: 0.6,
  },
  timeUnitValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
    minWidth: 32,
    textAlign: 'center',
  },
  timeColon: {
    fontSize: 26,
    fontWeight: '800',
    color: '#6B7280',
    marginTop: 16,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    padding: 6,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  stepperBtnText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  ampmCol: {
    gap: 6,
    marginLeft: 8,
  },
  ampmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
  },
  ampmBtnActive: {
    backgroundColor: '#FF5A0A',
  },
  ampmText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280',
  },
  ampmTextActive: {
    color: '#FFFFFF',
  },
  dialogActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 20,
  },
  dialogCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  dialogCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  dialogApplyBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#FF5A0A',
  },
  dialogApplyText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // DATE PICKER STYLES
  datePresetsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  datePresetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
  },
  datePresetText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  dateStepperContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 10,
  },
  dateStepperCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },

  // TIMEZONE SEARCH & LIST
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#111827',
  },
  tzItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#F9FAFB',
  },
  tzItemCardSelected: {
    backgroundColor: '#FFF4ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  tzTextCol: {
    flex: 1,
  },
  tzLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  tzId: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 2,
  },

  // CONFIRMATION DIALOG (DISCARD & CONFLICT)
  warningIconBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
  confirmDialogTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
  },
  confirmDialogSub: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  confirmActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  confirmCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  confirmDiscardBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDiscardText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
