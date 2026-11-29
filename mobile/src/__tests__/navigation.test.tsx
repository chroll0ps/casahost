import React from 'react';
import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { RootNavigator } from '../navigation/RootNavigator';
import { useAuthStore } from '../auth/auth-store';
import { queryClient } from '../state/query-client';
import { apiClient } from '../api/client';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn().mockResolvedValue([]),
      post: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

describe('Navigation Foundation Smoke Test', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.get as jest.Mock).mockResolvedValue([]);
    useAuthStore.setState({
      sessionState: 'NO_SESSION',
      user: null,
      trustedDeviceId: null,
      error: null,
    });
  });

  it('renders ActivationScreen when sessionState is NO_SESSION', async () => {
    useAuthStore.setState({ sessionState: 'NO_SESSION' });

    const { getByText, getByPlaceholderText, queryByText } = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <RootNavigator />
      </SafeAreaProvider>
    );

    expect(getByText('Activate Account')).toBeTruthy();
    expect(getByPlaceholderText('Enter numeric ID (e.g. 10)')).toBeTruthy();
    expect(queryByText('Showcase Available In Production')).toBeNull();
  });

  it('renders LocalUnlockScreen when sessionState is LOCKED', async () => {
    useAuthStore.setState({
      sessionState: 'LOCKED',
      user: { id: 1, email: 'owner@casahost.com', firstName: 'Jean', lastName: 'Dupont', role: 'OWNER' },
    });

    const { getByText } = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <RootNavigator />
      </SafeAreaProvider>
    );

    expect(getByText('Welcome back!')).toBeTruthy();
    expect(getByText('Please unlock your account')).toBeTruthy();
  });

  it('mounts RootNavigator with default tabs when sessionState is UNLOCKED', async () => {
    useAuthStore.setState({
      sessionState: 'UNLOCKED',
      user: { id: 1, email: 'owner@casahost.com', firstName: 'Jean', lastName: 'Dupont', role: 'OWNER' },
    });

    const { getByLabelText } = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <QueryClientProvider client={queryClient}>
          <RootNavigator />
        </QueryClientProvider>
      </SafeAreaProvider>
    );

    expect(getByLabelText('Home')).toBeTruthy();
    expect(getByLabelText('Rooms')).toBeTruthy();
    expect(getByLabelText('Automations')).toBeTruthy();
    expect(getByLabelText('Profile')).toBeTruthy();
  });
});



