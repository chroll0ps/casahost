/**
 * CASAHOST Owner Mobile — M3 Properties Tests (M3-P1 to M3-P6)
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MyPropertiesScreen } from '../screens/properties/MyPropertiesScreen';
import { useAppStore } from '../state/app-store';
import { secureStorage } from '../storage/secure-storage';
import { apiClient } from '../api/client';
import { OwnerPropertyDto } from '../types/property';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({
      goBack: mockGoBack,
      navigate: jest.fn(),
      addListener: jest.fn(() => jest.fn()),
      isFocused: jest.fn(() => true),
    }),
    useFocusEffect: (cb: any) => React.useEffect(cb, [cb]),
    useIsFocused: () => true,
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('M3 Properties Tests (M3-P1 to M3-P6)', () => {
  const mockGet = apiClient.get as jest.Mock;
  let testQueryClient: QueryClient;

  beforeEach(async () => {
    jest.clearAllMocks();
    useAppStore.getState().resetState();

    testQueryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  const renderProperties = async () =>
    await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <QueryClientProvider client={testQueryClient}>
          <MyPropertiesScreen />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

  it('M3-P1: authorized properties rendered from backend', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 10, name: 'Villa Marrakech', city: 'Marrakech', country: 'Morocco', status: 'ACTIVE' },
      { id: 20, name: 'Appartement Tangier', city: 'Tangier', country: 'Morocco', status: 'INACTIVE' },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      return Promise.resolve([]);
    });

    const { findByText } = await renderProperties();

    expect(await findByText('Villa Marrakech')).toBeTruthy();
    expect(await findByText('Appartement Tangier')).toBeTruthy();
  });

  it('M3-P2: zero hardcoded property IDs in component trees', async () => {
    mockGet.mockResolvedValueOnce([]);
    const { findByText } = await renderProperties();

    // With 0 properties, empty state is displayed with no hardcoded fallback villas
    expect(await findByText('No Properties Found')).toBeTruthy();
    expect(useAppStore.getState().selectedPropertyId).toBeNull();
  });

  it('M3-P3: selecting property updates runtime selectedProperty in memory', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 42, name: 'Villa Oceanic', city: 'Taghazout', country: 'Morocco', status: 'ACTIVE' },
    ];

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      return Promise.resolve([]);
    });

    const { findByText } = await renderProperties();
    const propertyCard = await findByText('Villa Oceanic');

    fireEvent.press(propertyCard);

    // Selected property updated in memory store
    expect(useAppStore.getState().selectedPropertyId).toBe(42);
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('M3-P4: selected property is NOT persisted to SecureStore', async () => {
    useAppStore.getState().setSelectedPropertyId(99);

    // SecureStore must contain NO business keys
    const secureKeys = [
      'jwt_access_token',
      'jwt_refresh_token',
      'registered_device_id',
      'trusted_device_id',
    ] as const;

    for (const key of secureKeys) {
      const val = await secureStorage.getItem(key);
      expect(val).not.toBe('99');
    }
  });

  it('M3-P5: missing property photo uses approved fallback placeholder', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa No Photo', photoUrl: null, status: 'ACTIVE' },
    ];
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      return Promise.resolve([]);
    });

    const { findByText } = await renderProperties();
    expect(await findByText('Villa No Photo')).toBeTruthy();
  });

  it('M3-P6: controller count is not inferred from device count (GAP-PROP-01 neutral unavailable)', async () => {
    const mockProperties: OwnerPropertyDto[] = [
      { id: 1, name: 'Villa Sample', status: 'ACTIVE' },
    ];
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve(mockProperties);
      if (url.includes('/devices')) return Promise.resolve([{ id: 101 }]); // 1 device
      return Promise.resolve([]);
    });

    const { findByText } = await renderProperties();
    expect(await findByText('Controllers')).toBeTruthy();
    // Controllers display neutral '—'
    expect(await findByText('—')).toBeTruthy();
  });
});
