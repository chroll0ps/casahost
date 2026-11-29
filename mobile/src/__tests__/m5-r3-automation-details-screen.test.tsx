import React from 'react';
import { render, waitFor, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../api/client';
import { useAppStore } from '../state/app-store';
import { AutomationDetailsScreen } from '../screens/automations/AutomationDetailsScreen';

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

const mockGet = apiClient.get as jest.Mock;
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
    }),
    useRoute: () => ({
      name: 'AutomationDetails',
      params: { propertyId: 10, automationId: 42 },
    }),
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function renderDetailsScreen() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });

  return render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={queryClient}>
        <AutomationDetailsScreen />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

describe('AutomationDetailsScreen Flagship Primary Trigger & Multi-Conditions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.setState({ selectedPropertyId: 10 });

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') {
        return Promise.resolve([{ id: 10, name: 'Villa Oceanic' }]);
      }
      if (url === '/api/owner/rules/42') {
        return Promise.resolve({
          id: 42,
          propertyId: 10,
          name: 'Climate & Security Guard',
          description: 'Monitors living room climate with compound security conditions',
          enabled: true,
          triggerType: 'TELEMETRY_THRESHOLD',
          sourceDeviceId: 101,
          sourceDeviceName: 'Living Room Sensor',
          sourceField: 'temperature',
          comparisonOperator: 'GT',
          comparisonValue: 24,
          sceneId: 77,
          sceneName: 'Evening Scene',
          version: 2,
          cooldownSeconds: 60,
          conditionTree: {
            type: 'AND',
            children: [
              {
                type: 'PREDICATE',
                sourceType: 'DEVICE_STATE',
                sourceDeviceId: 102,
                field: 'power',
                operator: 'EQ',
                value: 'ON',
              },
              {
                type: 'PREDICATE',
                sourceType: 'TELEMETRY',
                sourceDeviceId: 103,
                field: 'humidity',
                operator: 'LT',
                value: 40,
              },
            ],
          },
        });
      }
      if (url === '/api/owner/rule-executions') {
        return Promise.resolve({
          content: [
            {
              id: 1,
              ruleId: 42,
              triggeredAt: new Date(Date.now() - 3600000).toISOString(),
              status: 'SUCCESS',
            },
          ],
          totalElements: 1,
        });
      }
      if (url === '/api/owner/properties/10/rooms') {
        return Promise.resolve([
          { id: 201, name: 'Living Room' },
          { id: 202, name: 'Master Bedroom' },
        ]);
      }
      if (url === '/api/owner/devices') {
        return Promise.resolve([
          {
            id: 101,
            displayName: 'Living Room Climate Sensor',
            deviceType: 'TEMPERATURE_SENSOR',
            roomId: 201,
          },
          {
            id: 102,
            displayName: 'Living Room AC',
            deviceType: 'AIR_CONDITIONER',
            roomId: 201,
          },
          {
            id: 103,
            displayName: 'Balcony Humidity Sensor',
            deviceType: 'TEMPERATURE_SENSOR',
            roomId: 201,
          },
        ]);
      }
      if (url === '/api/owner/scenes/77') {
        return Promise.resolve({
          id: 77,
          name: 'Evening Scene',
          actions: [
            {
              id: 501,
              deviceDisplayName: 'Living Room AC',
              capabilityCode: 'AIR_CONDITIONER',
              parameters: { targetTemperature: 22, mode: 'COOL' },
            },
          ],
        });
      }
      return Promise.reject(new Error(`Unhandled GET: ${url}`));
    });
  });

  it('renders flagship Primary Trigger card even when compound conditions exist', async () => {
    const screen = await renderDetailsScreen();

    // Primary trigger card should be present with testID
    const triggerCard = await screen.findByTestId('automation-details-primary-trigger');
    expect(triggerCard).toBeTruthy();

    // Primary trigger title should be the primary device display name
    expect(screen.getByText('Living Room Climate Sensor')).toBeTruthy();
    // TRIGGER badge must be present
    expect(screen.getByText('TRIGGER')).toBeTruthy();
    // Subtitle must describe the primary trigger statement
    expect(screen.getByText('When Temperature rises above 24°C')).toBeTruthy();
    // Room pill
    expect(screen.getAllByText('Living Room').length).toBeGreaterThan(0);

    // Multi-condition guard section must ALSO be present beneath the primary trigger
    expect(screen.getByText('WITH A CONDITION OF')).toBeTruthy();
    expect(screen.getByText('ALL MUST MATCH')).toBeTruthy();

    // Condition card 1 and 2
    expect(screen.getByText('Living Room AC')).toBeTruthy();
    expect(screen.getByText('Balcony Humidity Sensor')).toBeTruthy();
  });

  it('navigates to AutomationEdit when primary trigger card is tapped', async () => {
    const screen = await renderDetailsScreen();

    const triggerCard = await screen.findByTestId('automation-details-primary-trigger');
    expect(triggerCard).toBeTruthy();
    fireEvent.press(triggerCard);

    expect(mockNavigate).toHaveBeenCalledWith('AutomationEdit', {
      propertyId: 10,
      automationId: 42,
    });
  });
});

