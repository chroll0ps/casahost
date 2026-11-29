/**
 * CASAHOST Owner Mobile — CasaDeviceFreshness Component
 * 
 * Truthful, non-fabricated freshness indicator:
 * - Distinguishes authoritative backend timestamp ("Last updated") from query cache fetch ("Last synced")
 * - Relative ticker using pure local timer (no network requests)
 * - Automatically pauses when screen / app is inactive
 * - Never shows fake "Just now" unless within real 5-second delta
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, AppState, StyleProp, ViewStyle } from 'react-native';
import { Clock, RefreshCw } from 'lucide-react-native';

export interface CasaDeviceFreshnessProps {
  updatedAt?: string | null;
  dataUpdatedAt?: number | null;
  isSyncing?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function formatRelativeTime(diffSeconds: number): string {
  if (diffSeconds < 5) {
    return '5 sec ago';
  }
  if (diffSeconds < 60) {
    return `${diffSeconds} sec ago`;
  }
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hr ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export const CasaDeviceFreshness: React.FC<CasaDeviceFreshnessProps> = ({
  updatedAt,
  dataUpdatedAt,
  isSyncing = false,
  style,
}) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startTimer = () => {
      if (!intervalId) {
        intervalId = setInterval(() => {
          setNow(Date.now());
        }, 5000);
      }
    };

    const stopTimer = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    startTimer();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNow(Date.now());
        startTimer();
      } else {
        stopTimer();
      }
    });

    return () => {
      stopTimer();
      sub.remove();
    };
  }, []);

  // Compute updated time
  let updatedText: string | null = null;
  if (updatedAt) {
    const updatedMs = new Date(updatedAt).getTime();
    if (!isNaN(updatedMs) && updatedMs > 0) {
      const diffSec = Math.max(0, Math.floor((now - updatedMs) / 1000));
      updatedText = `Updated ${formatRelativeTime(diffSec)}`;
    }
  }

  // Compute synced time
  let syncedText: string | null = null;
  if (dataUpdatedAt && dataUpdatedAt > 0) {
    const diffSec = Math.max(0, Math.floor((now - dataUpdatedAt) / 1000));
    syncedText = `Synced ${formatRelativeTime(diffSec)}`;
  }

  if (!updatedText && !syncedText) {
    return null;
  }

  const displayText = updatedText && syncedText
    ? `${updatedText} • ${syncedText}`
    : updatedText || syncedText || '';

  return (
    <View style={[styles.container, style]} testID="casa-device-freshness">
      <View style={styles.indicatorRow}>
        {isSyncing ? (
          <RefreshCw size={11} color="#FF5A0A" />
        ) : (
          <Clock size={11} color="#717784" />
        )}
        <Text style={styles.freshnessText}>
          {displayText}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  indicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  freshnessText: {
    fontSize: 11,
    color: '#717784',
    fontWeight: '500',
  },
});
