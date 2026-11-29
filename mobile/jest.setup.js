/* global jest */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { notifyManager } from '@tanstack/react-query';
notifyManager.setBatchNotifyFunction((fn) => fn());
notifyManager.setScheduler((fn) => fn());

// Mock react-native-safe-area-context
import 'react-native-safe-area-context/jest/mock';

// Mock @react-native-community/netinfo
jest.mock('@react-native-community/netinfo', () => {
  return {
    addEventListener: jest.fn(() => jest.fn()),
    fetch: jest.fn(() =>
      Promise.resolve({
        isConnected: true,
        isInternetReachable: true,
        type: 'wifi',
      })
    ),
    useNetInfo: jest.fn(() => ({
      isConnected: true,
      isInternetReachable: true,
      type: 'wifi',
    })),
  };
});

// Mock expo-secure-store in-memory
const mockSecureStorage = new Map();
jest.mock('expo-secure-store', () => {
  return {
    getItemAsync: jest.fn((key) => Promise.resolve(mockSecureStorage.get(key) ?? null)),
    setItemAsync: jest.fn((key, value) => {
      mockSecureStorage.set(key, value);
      return Promise.resolve();
    }),
    deleteItemAsync: jest.fn((key) => {
      mockSecureStorage.delete(key);
      return Promise.resolve();
    }),
    isAvailableAsync: jest.fn(() => Promise.resolve(true)),
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    _mockClear: () => mockSecureStorage.clear(),
  };
});

// Mock lucide-react-native to provide lightweight SVG icon stubs
jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, {
    get: (_target, prop) => {
      const MockIcon = (props) => React.createElement(View, { testID: `lucide-icon-${String(prop)}`, ...props });
      MockIcon.displayName = String(prop);
      return MockIcon;
    },
  });
});

// Mock expo-crypto
jest.mock('expo-crypto', () => {
  return {
    CryptoDigestAlgorithm: {
      SHA256: 'SHA-256',
    },
    digestStringAsync: jest.fn((algorithm, str) => {
      let hash = 0;
      for (let i = 0; i < str.length; i++) {
        hash = (hash << 5) - hash + str.charCodeAt(i);
        hash |= 0;
      }
      return Promise.resolve(`mock_hash_${Math.abs(hash)}`);
    }),
    getRandomBytesAsync: jest.fn((byteCount) => {
      const arr = new Uint8Array(byteCount);
      for (let i = 0; i < byteCount; i++) arr[i] = (i * 37 + 13) % 256;
      return Promise.resolve(arr);
    }),
    randomUUID: jest.fn(() => '11111111-2222-3333-4444-555555555555'),
  };
});

// Mock expo-local-authentication
jest.mock('expo-local-authentication', () => {
  return {
    AuthenticationType: {
      FINGERPRINT: 1,
      FACIAL_RECOGNITION: 2,
      IRIS: 3,
    },
    hasHardwareAsync: jest.fn(() => Promise.resolve(true)),
    isEnrolledAsync: jest.fn(() => Promise.resolve(true)),
    supportedAuthenticationTypesAsync: jest.fn(() => Promise.resolve([2])),
    authenticateAsync: jest.fn(() => Promise.resolve({ success: true })),
  };
});

// Mock the native keystore bridge used for device-bound QR approval proofs.
jest.mock('react-native-biometrics', () => {
  return jest.fn().mockImplementation(() => ({
    createKeys: jest.fn(() => Promise.resolve({ publicKey: 'TEST_PUBLIC_KEY' })),
    createSignature: jest.fn(() => Promise.resolve({ success: true, signature: 'MOCK_SIGNATURE_FOR_UNIT_TEST' })),
    biometricKeysExist: jest.fn(() => Promise.resolve({ keysExist: true })),
  }));
});

// Mock expo-camera
jest.mock('expo-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    CameraView: (props) => React.createElement(View, { testID: 'mock-camera-view', ...props }),
    useCameraPermissions: jest.fn(() => [{ granted: true, canAskAgain: true }, jest.fn(() => Promise.resolve({ granted: true }))]),
  };
});// Mock expo-gl
jest.mock('expo-gl', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    GLView: (props) => React.createElement(View, { testID: 'mock-gl-view', ...props }),
  };
});

// Mock three
jest.mock('three', () => {
  return {
    WebGLRenderer: jest.fn(() => ({
      setSize: jest.fn(),
      setClearColor: jest.fn(),
      render: jest.fn(),
    })),
    Scene: jest.fn(() => ({
      add: jest.fn(),
    })),
    PerspectiveCamera: jest.fn(() => ({
      position: { set: jest.fn() },
      lookAt: jest.fn(),
    })),
    AmbientLight: jest.fn(),
    DirectionalLight: jest.fn(() => ({
      position: { set: jest.fn() },
    })),
    PointLight: jest.fn(() => ({
      position: { set: jest.fn() },
    })),
    Group: jest.fn(() => ({
      add: jest.fn(),
      rotation: { y: 0, x: 0 },
      position: { y: 0 },
    })),
    BoxGeometry: jest.fn(),
    MeshStandardMaterial: jest.fn(),
    MeshBasicMaterial: jest.fn(),
    Mesh: jest.fn(() => ({
      position: { set: jest.fn(), y: 0 },
    })),
  };
});

// Mock expo-notifications
const mockScheduledNotifications = new Map();
const mockNotificationCategories = new Map();
const mockResponseListeners = new Set();
const mockReceivedListeners = new Set();

jest.mock('expo-notifications', () => {
  return {
    setNotificationHandler: jest.fn(),
    scheduleNotificationAsync: jest.fn(async ({ identifier, content, trigger }) => {
      const id = identifier || `mock-id-${Date.now()}-${Math.random()}`;
      mockScheduledNotifications.set(id, { identifier: id, content, trigger });
      return id;
    }),
    cancelScheduledNotificationAsync: jest.fn(async (identifier) => {
      mockScheduledNotifications.delete(identifier);
    }),
    cancelAllScheduledNotificationsAsync: jest.fn(async () => {
      mockScheduledNotifications.clear();
    }),
    getAllScheduledNotificationsAsync: jest.fn(async () => {
      return Array.from(mockScheduledNotifications.values());
    }),
    setNotificationCategoryAsync: jest.fn(async (categoryId, actions, options) => {
      mockNotificationCategories.set(categoryId, { actions, options });
      return { categoryId, actions, options };
    }),
    getNotificationCategoriesAsync: jest.fn(async () => {
      return Array.from(mockNotificationCategories.entries()).map(([identifier, data]) => ({
        identifier,
        ...data,
      }));
    }),
    deleteNotificationCategoryAsync: jest.fn(async (categoryId) => {
      mockNotificationCategories.delete(categoryId);
      return true;
    }),
    addNotificationResponseReceivedListener: jest.fn((listener) => {
      mockResponseListeners.add(listener);
      return {
        remove: () => mockResponseListeners.delete(listener),
      };
    }),
    addNotificationReceivedListener: jest.fn((listener) => {
      mockReceivedListeners.add(listener);
      return {
        remove: () => mockReceivedListeners.delete(listener),
      };
    }),
    removeNotificationSubscription: jest.fn((subscription) => {
      subscription?.remove?.();
    }),
    requestPermissionsAsync: jest.fn(async () => ({
      status: 'granted',
      granted: true,
      canAskAgain: true,
      expires: 'never',
      ios: { status: 2, alert: true, badge: true, sound: true },
    })),
    getPermissionsAsync: jest.fn(async () => ({
      status: 'granted',
      granted: true,
      canAskAgain: true,
      expires: 'never',
      ios: { status: 2, alert: true, badge: true, sound: true },
    })),
    SchedulableTriggerInputTypes: {
      DATE: 'date',
      TIME_INTERVAL: 'timeInterval',
      DAILY: 'daily',
      WEEKLY: 'weekly',
      YEARLY: 'yearly',
      CALENDAR: 'calendar',
    },
    AndroidImportance: {
      DEFAULT: 3,
      HIGH: 4,
      MAX: 5,
    },
    _mockScheduledNotifications: mockScheduledNotifications,
    _mockCategories: mockNotificationCategories,
    _mockResponseListeners: mockResponseListeners,
    _mockReceivedListeners: mockReceivedListeners,
    _mockReset: () => {
      mockScheduledNotifications.clear();
      mockNotificationCategories.clear();
      mockResponseListeners.clear();
      mockReceivedListeners.clear();
    },
  };
});
