/**
 * CASAHOST Owner Mobile — Command Feedback Context
 * 
 * Provides global in-app feedback dispatch for physical device commands:
 * - Dynamic Island / notch notification triggers
 * - Fires on a correlated backend terminal command confirmation
 * - Zero raw command enums
 * - Graceful fallback if invoked outside provider
 */

import React, { createContext, useContext, useState, useCallback, useRef, useEffect, useMemo } from 'react';

export type CommandFeedbackType = 'success' | 'timeout' | 'error' | 'info';

export interface CommandFeedbackItem {
  id: string;
  type: CommandFeedbackType;
  title: string;
  subtitle?: string;
  durationMs?: number;
}

export interface CommandFeedbackContextValue {
  activeFeedback: CommandFeedbackItem | null;
  showFeedback: (item: Omit<CommandFeedbackItem, 'id'>) => void;
  dismissFeedback: () => void;
  notifyCommandSuccess: (
    commandType: string,
    deviceName?: string,
    parameters?: Record<string, unknown>
  ) => void;
  notifyCommandTimeout: (
    commandType?: string,
    deviceName?: string,
    stateRefreshed?: boolean
  ) => void;
  notifyCommandError: (
    errorMessage: string,
    deviceName?: string,
    title?: string
  ) => void;
}

export function formatCommandSuccessMessage(
  commandType: string,
  deviceName?: string,
  parameters?: Record<string, unknown>
): { title: string; subtitle?: string } {
  const name = deviceName || 'Device';
  const normType = (commandType || '').toUpperCase().trim();

  switch (normType) {
    case 'OPEN':
      return {
        title: `${name} opened`,
        subtitle: 'Verified live',
      };
    case 'CLOSE':
      return {
        title: `${name} closed`,
        subtitle: 'Verified live',
      };
    case 'SET_POSITION': {
      const pos = parameters?.position;
      return {
        title: typeof pos === 'number' ? `${name} set to ${pos}%` : `${name} position updated`,
        subtitle: 'Verified live',
      };
    }
    case 'TURN_ON':
      return {
        title: `${name} turned on`,
        subtitle: 'Verified live',
      };
    case 'TURN_OFF':
      return {
        title: `${name} turned off`,
        subtitle: 'Verified live',
      };
    case 'LOCK':
      return {
        title: `${name} locked`,
        subtitle: 'Verified live',
      };
    case 'UNLOCK':
      return {
        title: `${name} unlocked`,
        subtitle: 'Verified live',
      };
    case 'SET_TEMPERATURE': {
      const temp = parameters?.temperature;
      return {
        title: typeof temp === 'number' ? `${name} set to ${temp}°C` : `${name} temperature updated`,
        subtitle: 'Verified live',
      };
    }
    case 'SET_MODE': {
      const mode = parameters?.mode;
      return {
        title: typeof mode === 'string' ? `${name} set to ${mode.toLowerCase()}` : `${name} mode updated`,
        subtitle: 'Verified live',
      };
    }
    case 'SET_FAN_SPEED': {
      const fan = (parameters?.fanSpeed ?? parameters?.speed) as string | undefined;
      return {
        title: typeof fan === 'string' ? `${name} fan set to ${fan.toLowerCase()}` : `${name} fan speed updated`,
        subtitle: 'Verified live',
      };
    }
    case 'SET_BRIGHTNESS': {
      const b = parameters?.brightness;
      return {
        title: typeof b === 'number' ? `${name} brightness set to ${b}%` : `${name} brightness updated`,
        subtitle: 'Verified live',
      };
    }
    default:
      return {
        title: `${name} updated`,
        subtitle: 'Verified live',
      };
  }
}

const noopContext: CommandFeedbackContextValue = {
  activeFeedback: null,
  showFeedback: () => {},
  dismissFeedback: () => {},
  notifyCommandSuccess: () => {},
  notifyCommandTimeout: () => {},
  notifyCommandError: () => {},
};

export const CommandFeedbackContext = createContext<CommandFeedbackContextValue>(noopContext);

export interface CommandFeedbackProviderProps {
  children: React.ReactNode;
}

export const CommandFeedbackProvider: React.FC<CommandFeedbackProviderProps> = ({ children }) => {
  const [activeFeedback, setActiveFeedback] = useState<CommandFeedbackItem | null>(null);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissFeedback = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setActiveFeedback(null);
  }, []);

  const showFeedback = useCallback(
    (item: Omit<CommandFeedbackItem, 'id'>) => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }

      const id = `feedback_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
      const newItem: CommandFeedbackItem = {
        id,
        ...item,
      };

      setActiveFeedback(newItem);

      const duration = item.durationMs || 3200;
      dismissTimerRef.current = setTimeout(() => {
        setActiveFeedback((current) => (current?.id === id ? null : current));
      }, duration);
    },
    []
  );

  const notifyCommandSuccess = useCallback(
    (commandType: string, deviceName?: string, parameters?: Record<string, unknown>) => {
      const msg = formatCommandSuccessMessage(commandType, deviceName, parameters);
      showFeedback({
        type: 'success',
        title: msg.title,
        subtitle: msg.subtitle,
      });
    },
    [showFeedback]
  );

  const notifyCommandTimeout = useCallback(
    (_commandType?: string, _deviceName?: string, stateRefreshed = false) => {
      showFeedback({
        type: 'timeout',
        title: 'Confirmation delayed',
        subtitle: stateRefreshed
          ? 'Latest device state refreshed; command outcome remains unconfirmed.'
          : 'Checking the latest device state; command outcome remains unconfirmed.',
        durationMs: 4000,
      });
    },
    [showFeedback]
  );

  const notifyCommandError = useCallback(
    (errorMessage: string, _deviceName?: string, title = 'Command Failed') => {
      showFeedback({
        type: 'error',
        title,
        subtitle: errorMessage || 'Device is temporarily unavailable',
        durationMs: 4500,
      });
    },
    [showFeedback]
  );

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  const contextValue = useMemo<CommandFeedbackContextValue>(() => ({
    activeFeedback,
    showFeedback,
    dismissFeedback,
    notifyCommandSuccess,
    notifyCommandTimeout,
    notifyCommandError,
  }), [
    activeFeedback,
    showFeedback,
    dismissFeedback,
    notifyCommandSuccess,
    notifyCommandTimeout,
    notifyCommandError,
  ]);

  return (
    <CommandFeedbackContext.Provider
      value={contextValue}
    >
      {children}
    </CommandFeedbackContext.Provider>
  );
};

export function useCommandFeedback(): CommandFeedbackContextValue {
  return useContext(CommandFeedbackContext);
}
