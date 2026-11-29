/**
 * CASAHOST Owner Mobile — Centralized Environment Configuration
 * 
 * Supports dynamic localhost resolution between iOS Simulator (localhost)
 * and Android Emulator (10.0.2.2), while keeping production/staging endpoints configurable.
 */

import { Platform } from 'react-native';

export type AppEnvironment = 'development' | 'staging' | 'production';

export class ConfigurationError extends Error {
  public readonly code = 'INVALID_CONFIGURATION';
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

/**
 * Resolves API Base URL safely across development, staging, and production environments.
 * Strictly prohibits fallback to localhost in production/staging environments.
 */
export const resolveApiBaseUrl = (
  env: AppEnvironment,
  explicitUrl?: string,
  platform: string = Platform.OS
): string => {
  if (explicitUrl && explicitUrl.trim().length > 0) {
    return explicitUrl.trim();
  }

  if (env === 'production' || env === 'staging') {
    throw new ConfigurationError(
      `[SECURITY] Missing required API URL for ${env} environment. Production/staging apps must specify an explicit HTTPS backend URL via EXPO_PUBLIC_API_URL.`
    );
  }

  // Development environment resolution
  if (platform === 'android') {
    return 'http://10.0.2.2:8085';
  }
  return 'http://localhost:8085';
};

export interface EnvironmentConfig {
  env: AppEnvironment;
  apiBaseUrl: string;
  apiTimeoutMs: number;
  // Authenticated Owner SSE is enabled only after the backend has applied
  // owner/device/controller filtering.  It can still be explicitly disabled
  // for an environment without changing the transport implementation.
  realtimeEnabled: boolean;
  realtimeStreamPath: string;
  assistantApiPath?: string;
}

/** Assistant requests may only target the configured Spring origin. */
export const isSafeAssistantPath = (value?: string): value is string => {
  const path = value?.trim() ?? '';
  if (!path.startsWith('/') || path.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(path)) return false;
  const lowered = path.toLowerCase();
  return !['fastapi', 'mlflow', 'prometheus', 'grafana', 'mqtt', 'hivemq', 'postgres', 'supabase', '/internal/'].some((token) => lowered.includes(token));
};

const currentEnv: AppEnvironment = 
  (process.env.EXPO_PUBLIC_APP_ENV as AppEnvironment) ||
  (__DEV__ ? 'development' : 'production');

const explicitApiUrl = process.env.EXPO_PUBLIC_API_URL;

export const ENV: EnvironmentConfig = {
  env: currentEnv,
  apiBaseUrl: resolveApiBaseUrl(currentEnv, explicitApiUrl),
  
  apiTimeoutMs: 15_000,
  realtimeEnabled: process.env.EXPO_PUBLIC_REALTIME_ENABLED !== 'false',
  realtimeStreamPath: '/api/owner/realtime/stream',
  assistantApiPath: process.env.EXPO_PUBLIC_ASSISTANT_API_PATH,
};
