/**
 * CASAHOST Owner Mobile — shared brightness/position control.
 *
 * Range gestures are local previews. A single command is emitted when the
 * finger releases, so moving a control never creates a command storm.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Minus, Plus, Sliders, Sun } from 'lucide-react-native';
import { NumericRange } from '../../types/device';
import { colors } from '../../design-system/tokens/colors';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

export interface CasaRangeControlProps {
  label?: string;
  value?: number | null;
  range?: NumericRange;
  onChange: (value: number) => void;
  disabled?: boolean;
  isUpdating?: boolean;
  variant?: 'compact' | 'hero';
  icon?: 'brightness' | 'curtain' | 'custom';
  presets?: number[];
  style?: ViewStyle;
  testID?: string;
}

const DEFAULT_RANGE: NumericRange = { min: 0, max: 100, step: 5, unit: '%' };

export function valueFromRangePosition(
  locationX: number,
  trackWidth: number,
  range: NumericRange = DEFAULT_RANGE
): number {
  const fraction = Math.max(0, Math.min(1, trackWidth > 0 ? locationX / trackWidth : 0));
  const raw = range.min + fraction * (range.max - range.min);
  const step = range.step || 1;
  const stepped = Math.round((raw - range.min) / step) * step + range.min;
  return Math.max(range.min, Math.min(range.max, Math.round(stepped)));
}

export const CasaRangeControl: React.FC<CasaRangeControlProps> = ({
  label,
  value,
  range = DEFAULT_RANGE,
  onChange,
  disabled = false,
  isUpdating = false,
  variant = 'compact',
  icon = 'brightness',
  presets = [25, 50, 75, 100],
  style,
  testID,
}) => {
  const min = range.min;
  const max = range.max;
  const step = range.step || 1;
  const [previewValue, setPreviewValue] = useState<number | null>(null);
  const previewValueRef = useRef<number | null>(null);
  const trackWidthRef = useRef(280);
  const valueRef = useRef(value);
  const rangeRef = useRef(range);
  const onChangeRef = useRef(onChange);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    valueRef.current = value;
    rangeRef.current = range;
    onChangeRef.current = onChange;
    disabledRef.current = disabled;
  }, [disabled, onChange, range, value]);

  const displayedValue = previewValue ?? value;
  const hasDisplayedValue = displayedValue != null && Number.isFinite(displayedValue);
  const canDecrease = hasDisplayedValue && displayedValue! - step >= min && !disabled;
  const canIncrease = hasDisplayedValue && displayedValue! + step <= max && !disabled;

  const commitDraft = useCallback(() => {
    const draft = previewValueRef.current;
    setPreviewValue(null);
    previewValueRef.current = null;
    const currentValue = valueRef.current;
    const hasCurrentValue = currentValue != null && Number.isFinite(currentValue);
    if (draft != null && (!hasCurrentValue || Math.abs(draft - currentValue!) >= 0.01)) onChangeRef.current(draft);
  }, []);

  const updateDraftFromTouch = useCallback((locationX: number) => {
    if (disabledRef.current) return;
    const next = valueFromRangePosition(locationX, trackWidthRef.current, rangeRef.current);
    previewValueRef.current = next;
    setPreviewValue((current) => current === next ? current : next);
  }, []);

  const gestureCallbacksRef = useRef({ updateDraftFromTouch, commitDraft });
  useEffect(() => {
    gestureCallbacksRef.current = { updateDraftFromTouch, commitDraft };
  }, [commitDraft, updateDraftFromTouch]);

  const [panResponder, setPanResponder] = useState<ReturnType<typeof PanResponder.create> | null>(null);
  useEffect(() => {
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => gestureCallbacksRef.current.updateDraftFromTouch(event.nativeEvent.locationX),
      onPanResponderMove: (event) => gestureCallbacksRef.current.updateDraftFromTouch(event.nativeEvent.locationX),
      onPanResponderRelease: () => gestureCallbacksRef.current.commitDraft(),
      onPanResponderTerminate: () => gestureCallbacksRef.current.commitDraft(),
      onPanResponderTerminationRequest: () => false,
    });
    setPanResponder(responder);
  }, []);

  const handleTrackLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      trackWidthRef.current = width;
    }
  };

  const handleDecrease = () => {
    if (canDecrease) onChange(Math.max(min, Math.round((displayedValue! - step) * 10) / 10));
  };

  const handleIncrease = () => {
    if (canIncrease) onChange(Math.min(max, Math.round((displayedValue! + step) * 10) / 10));
  };

  const percent = hasDisplayedValue
    ? Math.max(0, Math.min(100, ((displayedValue! - min) / (max - min)) * 100))
    : null;

  const track = (
    <View
      style={[styles.interactiveTrackWrapper, variant === 'compact' && styles.compactTrackWrapper]}
      onLayout={handleTrackLayout}
      {...(panResponder?.panHandlers ?? {})}
      accessibilityRole="adjustable"
      accessibilityLabel={`Adjust ${label || 'level'}`}
      accessibilityValue={{ min, max, now: hasDisplayedValue ? displayedValue! : undefined }}
    >
      <View style={styles.trackContainer}>
        {percent != null && <View style={[styles.trackFill, { width: `${percent}%` }]} />}
        {percent != null && <View style={[styles.sliderThumb, { left: `${percent}%` }]} />}
      </View>
    </View>
  );

  if (variant === 'hero') {
    return (
      <View style={[styles.heroCard, style]} testID={testID}>
        <View style={styles.heroHeader}>
          <View style={styles.labelRow}>
            {icon === 'brightness' ? <Sun size={18} color={colors.primary} /> : <Sliders size={18} color={colors.primary} />}
            <Text style={styles.heroLabel}>{label || 'Level'}</Text>
          </View>
          {isUpdating ? (
            <View style={styles.updatingBadge}>
              <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.6 }] }} />
              <Text style={styles.updatingText}>Updating...</Text>
            </View>
          ) : <Text style={styles.heroValueText}>{hasDisplayedValue ? `${Math.round(displayedValue!)}%` : '—'}</Text>}
        </View>
        {track}
        <View style={styles.heroButtonsRow}>
          <TouchableOpacity
            style={[styles.stepperButton, !canDecrease && styles.buttonDisabled]}
            onPress={handleDecrease}
            disabled={!canDecrease}
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${label || 'value'}`}
          >
            <Minus size={20} color={canDecrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.4} />
          </TouchableOpacity>
          <View style={styles.presetsGroup}>
            {presets.map((preset) => {
              const selected = hasDisplayedValue && Math.round(displayedValue!) === preset;
              return (
                <TouchableOpacity
                  key={preset}
                  style={[styles.presetChip, selected && styles.presetChipSelected]}
                  onPress={() => onChange(preset)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={`Set to ${preset}%`}
                >
                  <Text style={[styles.presetChipText, selected && styles.presetChipTextSelected]}>{preset}%</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity
            style={[styles.stepperButton, !canIncrease && styles.buttonDisabled]}
            onPress={handleIncrease}
            disabled={!canIncrease}
            accessibilityRole="button"
            accessibilityLabel={`Increase ${label || 'value'}`}
          >
            <Plus size={20} color={canIncrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.4} />
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.compactContainer, style]} testID={testID}>
      <TouchableOpacity
        style={[styles.compactButton, !canDecrease && styles.buttonDisabled]}
        onPress={handleDecrease}
        disabled={!canDecrease}
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label || 'value'}`}
      >
        <Minus size={14} color={canDecrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.5} />
      </TouchableOpacity>
      <View style={styles.compactTrackSlot}>
        {isUpdating ? <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.7 }] }} /> : (
          <Text style={styles.compactValueText}>{hasDisplayedValue ? `${Math.round(displayedValue!)}%` : '—'}</Text>
        )}
      </View>
      <TouchableOpacity
        style={[styles.compactButton, !canIncrease && styles.buttonDisabled]}
        onPress={handleIncrease}
        disabled={!canIncrease}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label || 'value'}`}
      >
        <Plus size={14} color={canIncrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.5} />
      </TouchableOpacity>
      <View style={styles.compactGestureTrack}>{track}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  compactContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8F9FA', borderRadius: radii.md, borderWidth: 1, borderColor: '#E6E8EC', paddingHorizontal: 3, paddingVertical: 3, minWidth: 164 },
  compactButton: { width: 28, height: 28, borderRadius: radii.sm, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#E6E8EC' },
  compactTrackSlot: { minWidth: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  compactValueText: { fontSize: 13, fontFamily: typography.fontFamily.semiBold, color: '#17191D' },
  compactGestureTrack: { flex: 1, minWidth: 52 },
  heroCard: { backgroundColor: '#FFFFFF', borderRadius: radii.xl, padding: 20, borderWidth: 1, borderColor: '#E6E8EC', marginBottom: 16, shadowColor: '#000000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2 },
  heroHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroLabel: { fontSize: 15, fontFamily: typography.fontFamily.semiBold, color: '#17191D' },
  heroValueText: { fontSize: 22, fontFamily: typography.fontFamily.bold, color: '#17191D' },
  updatingBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FFF4ED', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radii.full },
  updatingText: { fontSize: 11, fontFamily: typography.fontFamily.medium, color: colors.primary },
  interactiveTrackWrapper: { paddingVertical: 10, marginBottom: 18, justifyContent: 'center', minWidth: 1 },
  compactTrackWrapper: { paddingVertical: 4, marginBottom: 0 },
  trackContainer: { height: 14, backgroundColor: '#F1F3F5', borderRadius: 7, position: 'relative', justifyContent: 'center' },
  trackFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 7 },
  sliderThumb: { position: 'absolute', top: -5, marginLeft: -12, width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: colors.primary, shadowColor: '#000000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 4, elevation: 4 },
  heroButtonsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  stepperButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F8F9FA', borderWidth: 1, borderColor: '#E6E8EC', justifyContent: 'center', alignItems: 'center' },
  presetsGroup: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  presetChip: { flex: 1, paddingVertical: 10, borderRadius: radii.md, backgroundColor: '#F8F9FA', borderWidth: 1, borderColor: '#E6E8EC', alignItems: 'center' },
  presetChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  presetChipText: { fontSize: 13, fontFamily: typography.fontFamily.medium, color: '#717784' },
  presetChipTextSelected: { color: '#FFFFFF', fontFamily: typography.fontFamily.semiBold },
  buttonDisabled: { opacity: 0.35 },
});
