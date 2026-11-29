/**
 * CASAHOST Owner Mobile — shared AC temperature control.
 *
 * The hero arc is a local draft interaction: finger movement only updates
 * the preview, and the command is committed once when the finger lifts.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { ChevronRight, Minus, Plus, Snowflake } from 'lucide-react-native';
import { NumericRange } from '../../types/device';
import { CONTRACT_AC_TEMP_RANGE } from '../../utils/device-capabilities';
import { colors } from '../../design-system/tokens/colors';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

export interface CasaTemperatureControlProps {
  temperature?: number | null;
  range?: NumericRange;
  onChange: (newTemp: number) => void;
  onGestureEnd?: (newTemp: number) => void;
  disabled?: boolean;
  isUpdating?: boolean;
  variant?: 'compact' | 'hero';
  modeLabel?: string;
  style?: ViewStyle;
  testID?: string;
}

const ARC_CX = 130;
const ARC_CY = 130;
const ARC_R = 96;
const SVG_WIDTH = 260;
const SVG_HEIGHT = 145;

/** Converts a touch point in the arc view into a clamped, stepped temperature. */
export function temperatureFromArcPoint(
  touchX: number,
  touchY: number,
  range: NumericRange = CONTRACT_AC_TEMP_RANGE
): number {
  const dx = touchX - ARC_CX;
  const dy = ARC_CY - touchY;
  let angle = Math.atan2(dy, dx);
  if (angle < 0) angle = dx < 0 ? Math.PI : 0;
  const fraction = Math.max(0, Math.min(1, 1 - angle / Math.PI));
  const raw = range.min + fraction * (range.max - range.min);
  const step = range.step || 1;
  const stepped = Math.round((raw - range.min) / step) * step + range.min;
  return Math.max(range.min, Math.min(range.max, Math.round(stepped)));
}

export const CasaTemperatureControl: React.FC<CasaTemperatureControlProps> = ({
  temperature,
  range = CONTRACT_AC_TEMP_RANGE,
  onChange,
  onGestureEnd,
  disabled = false,
  isUpdating = false,
  variant = 'compact',
  modeLabel = 'Cool',
  style,
  testID,
}) => {
  const min = range.min;
  const max = range.max;
  const step = range.step || 1;
  const [previewValue, setPreviewValue] = useState<number | null>(null);
  const previewValueRef = useRef<number | null>(null);
  const temperatureRef = useRef(temperature);
  const rangeRef = useRef(range);
  const onChangeRef = useRef(onChange);
  const onGestureEndRef = useRef(onGestureEnd);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    temperatureRef.current = temperature;
    rangeRef.current = range;
    onChangeRef.current = onChange;
    onGestureEndRef.current = onGestureEnd;
    disabledRef.current = disabled;
  }, [disabled, onChange, onGestureEnd, range, temperature]);

  const displayedTemperature = previewValue ?? temperature;
  const commitDraft = useCallback(() => {
    const draft = previewValueRef.current;
    setPreviewValue(null);
    previewValueRef.current = null;
    const currentTemperature = temperatureRef.current;
    const hasCurrentTemperature = currentTemperature != null && Number.isFinite(currentTemperature);
    if (draft != null && (!hasCurrentTemperature || Math.abs(draft - currentTemperature!) >= 0.01)) {
      (onGestureEndRef.current ?? onChangeRef.current)(draft);
    }
  }, []);

  const updateDraftFromTouch = useCallback((touchX: number, touchY: number) => {
    if (disabledRef.current) return;
    const next = temperatureFromArcPoint(touchX, touchY, rangeRef.current);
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
      onPanResponderGrant: (event) => gestureCallbacksRef.current.updateDraftFromTouch(event.nativeEvent.locationX, event.nativeEvent.locationY),
      onPanResponderMove: (event) => gestureCallbacksRef.current.updateDraftFromTouch(event.nativeEvent.locationX, event.nativeEvent.locationY),
      onPanResponderRelease: () => gestureCallbacksRef.current.commitDraft(),
      onPanResponderTerminate: () => gestureCallbacksRef.current.commitDraft(),
      onPanResponderTerminationRequest: () => false,
    });
    setPanResponder(responder);
  }, []);

  const activeTemperature = previewValue ?? displayedTemperature;
  const activeHasTarget = activeTemperature != null && Number.isFinite(activeTemperature);
  const canDecrease = activeHasTarget && activeTemperature! - step >= min && !disabled;
  const canIncrease = activeHasTarget && activeTemperature! + step <= max && !disabled;

  const handleDecrease = () => {
    if (!canDecrease) return;
    onChange(Math.max(min, Math.round((activeTemperature! - step) * 10) / 10));
  };

  const handleIncrease = () => {
    if (!canIncrease) return;
    onChange(Math.min(max, Math.round((activeTemperature! + step) * 10) / 10));
  };

  const displayTemp = activeHasTarget
    ? step % 1 === 0 ? activeTemperature!.toFixed(0) : activeTemperature!.toFixed(1)
    : '—';
  const progress = activeHasTarget
    ? Math.max(0, Math.min(1, (activeTemperature! - min) / (max - min)))
    : 0.5;
  const knobAngle = Math.PI * (1 - progress);
  const knobX = ARC_CX + ARC_R * Math.cos(knobAngle);
  const knobY = ARC_CY - ARC_R * Math.sin(knobAngle);
  const bgPath = `M ${ARC_CX - ARC_R} ${ARC_CY} A ${ARC_R} ${ARC_R} 0 0 1 ${ARC_CX + ARC_R} ${ARC_CY}`;
  const activePath = !activeHasTarget || progress <= 0.01
    ? `M ${ARC_CX - ARC_R} ${ARC_CY} A ${ARC_R} ${ARC_R} 0 0 1 ${ARC_CX - ARC_R + 0.1} ${ARC_CY}`
    : `M ${ARC_CX - ARC_R} ${ARC_CY} A ${ARC_R} ${ARC_R} 0 0 1 ${knobX} ${knobY}`;

  if (variant === 'hero') {
    return (
      <View style={[styles.heroCard, style]} testID={testID}>
        <View style={styles.topHeaderRow}>
          <View>
            <Text style={styles.targetTempSubtitle}>Target Temperature</Text>
          </View>
          <View style={styles.modeBadgePill}>
            <Snowflake size={16} color={colors.primary} />
            <Text style={styles.modeBadgeText}>Mode {modeLabel}</Text>
            <ChevronRight size={14} color="#717784" />
          </View>
        </View>

        <View style={styles.temperatureReadout}>
          <Text style={styles.temperatureReadoutValue}>
            {displayTemp}{activeHasTarget ? '°C' : ''}
          </Text>
          <Text style={styles.temperatureReadoutMode}>
            {previewValue != null ? 'Preview' : modeLabel}
          </Text>
        </View>

        <View
          style={styles.arcContainer}
          {...(panResponder?.panHandlers ?? {})}
          accessibilityRole="adjustable"
          accessibilityLabel="Adjust temperature"
          accessibilityValue={{ min, max, now: activeHasTarget ? activeTemperature! : undefined }}
        >
          <Svg width={SVG_WIDTH} height={SVG_HEIGHT} viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}>
            <Path d={bgPath} stroke="#E6E8EC" strokeWidth={8} strokeLinecap="round" fill="none" />
            <Path d={activePath} stroke={colors.primary} strokeWidth={8} strokeLinecap="round" fill="none" />
            {activeHasTarget && (
              <Circle cx={knobX} cy={knobY} r={12} fill="#FFFFFF" stroke={colors.primary} strokeWidth={3} />
            )}
          </Svg>
        </View>

        <View style={styles.stepperPill}>
          <TouchableOpacity
            style={[styles.stepperBtn, !canDecrease && styles.buttonDisabled]}
            onPress={handleDecrease}
            disabled={!canDecrease}
            accessibilityRole="button"
            accessibilityLabel="Decrease temperature"
          >
            <Minus size={18} color={canDecrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.4} />
          </TouchableOpacity>
          <View style={styles.stepperDivider} />
          <TouchableOpacity
            style={[styles.stepperBtn, !canIncrease && styles.buttonDisabled]}
            onPress={handleIncrease}
            disabled={!canIncrease}
            accessibilityRole="button"
            accessibilityLabel="Increase temperature"
          >
            <Plus size={18} color={canIncrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.4} />
          </TouchableOpacity>
        </View>

        {isUpdating && (
          <View style={styles.syncingRow}>
            <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.7 }] }} />
            <Text style={styles.syncingText}>Updating temperature...</Text>
          </View>
        )}

        <View style={styles.presetsRow}>
          {[18, 20, 22, 24, 26].map((value) => {
            const selected = activeHasTarget && Math.abs(activeTemperature! - value) < 0.2;
            return (
              <TouchableOpacity
                key={value}
                style={[styles.presetChip, selected && styles.presetChipSelected]}
                onPress={() => onChange(value)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`Set to ${value} degrees`}
              >
                <Text style={[styles.presetChipText, selected && styles.presetChipTextSelected]}>{value}°C</Text>
              </TouchableOpacity>
            );
          })}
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
        accessibilityLabel="Decrease temperature"
      >
        <Minus size={14} color={canDecrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.5} />
      </TouchableOpacity>
      <View style={styles.compactValueBox}>
        {isUpdating ? <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.7 }] }} /> : (
          <Text style={styles.compactValueText}>{displayTemp}{activeHasTarget ? '°' : ''}</Text>
        )}
      </View>
      <TouchableOpacity
        style={[styles.compactButton, !canIncrease && styles.buttonDisabled]}
        onPress={handleIncrease}
        disabled={!canIncrease}
        accessibilityRole="button"
        accessibilityLabel="Increase temperature"
      >
        <Plus size={14} color={canIncrease ? '#17191D' : '#9CA3AF'} strokeWidth={2.5} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  compactContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8F9FA', borderRadius: radii.md, borderWidth: 1, borderColor: '#E6E8EC', paddingHorizontal: 3, paddingVertical: 3 },
  compactButton: { width: 28, height: 28, borderRadius: radii.sm, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#E6E8EC' },
  compactValueBox: { minWidth: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  compactValueText: { fontSize: 13, fontFamily: typography.fontFamily.semiBold, color: '#17191D' },
  heroCard: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 20, borderWidth: 1, borderColor: '#E6E8EC', marginBottom: 16, shadowColor: '#000000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2 },
  topHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  targetTempSubtitle: { fontSize: 12, fontFamily: typography.fontFamily.medium, color: '#717784' },
  modeBadgePill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFF4ED', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  modeBadgeText: { fontSize: 13, fontFamily: typography.fontFamily.semiBold, color: colors.primary },
  temperatureReadout: { alignItems: 'center', marginBottom: 2 },
  temperatureReadoutValue: { fontSize: 36, lineHeight: 42, fontFamily: typography.fontFamily.bold, color: '#17191D', letterSpacing: -0.5 },
  temperatureReadoutMode: { fontSize: 13, lineHeight: 18, fontFamily: typography.fontFamily.semiBold, color: colors.primary, textTransform: 'capitalize' },
  arcContainer: { alignItems: 'center', justifyContent: 'center', position: 'relative', height: SVG_HEIGHT + 8, marginVertical: 0 },
  stepperPill: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8F9FA', borderRadius: 20, borderWidth: 1, borderColor: '#E6E8EC', paddingHorizontal: 4, paddingVertical: 3, marginTop: 2 },
  stepperBtn: { width: 38, height: 32, alignItems: 'center', justifyContent: 'center' },
  stepperDivider: { width: 1, height: 18, backgroundColor: '#E6E8EC' },
  buttonDisabled: { opacity: 0.35 },
  syncingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginVertical: 6 },
  syncingText: { fontSize: 12, fontFamily: typography.fontFamily.medium, color: colors.primary },
  presetsRow: { flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 10 },
  presetChip: { flex: 1, paddingVertical: 8, borderRadius: radii.md, backgroundColor: '#F8F9FA', borderWidth: 1, borderColor: '#E6E8EC', alignItems: 'center' },
  presetChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  presetChipText: { fontSize: 13, fontFamily: typography.fontFamily.medium, color: '#717784' },
  presetChipTextSelected: { color: '#FFFFFF', fontFamily: typography.fontFamily.semiBold },
});
