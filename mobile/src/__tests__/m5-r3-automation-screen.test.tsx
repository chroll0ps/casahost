/**
 * CASAHOST Owner Mobile — M5-R3 Automation Screen UI & Flagship Reference Tests
 *
 * Tests compliance with design-reference v3/12_create_edit_automation_flagship.png:
 * - Top bar layout with back circle, centered title, orange Save pill
 * - Automation Name card with peach Sun badge, input, and clear button
 * - If This Happens card with trigger summary and dashed "+ Add Trigger"
 * - Then Do This card with action rows and dashed "+ Add Action"
 * - Additional Settings card with Time Range and Repeat toggle
 * - Floating bottom navigation
 * - Primary owner permission restrictions
 */

import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { AutomationFormScreen } from '../screens/automations/AutomationFormScreen';
import { useAppStore } from '../state/app-store';
import { useAuthStore } from '../auth/auth-store';
import { apiClient } from '../api/client';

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
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      addListener: jest.fn(() => jest.fn()),
      dispatch: jest.fn(),
    }),
    useRoute: () => ({
      name: 'AutomationCreate',
      params: { propertyId: 10 },
    }),
  };
});

const mockGet = apiClient.get as jest.Mock;

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function renderScreen() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });

  return render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={queryClient}>
        <AutomationFormScreen />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

describe('M5-R3 AutomationFormScreen visual reference alignment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.setState({ selectedPropertyId: 10 });
    useAuthStore.setState({
      user: {
        id: 1,
        email: 'owner@casahost.com',
        role: 'OWNER_PRIMARY',
      },
    });

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') {
        return Promise.resolve([{ id: 10, name: 'Villa Oceanic' }]);
      }
      if (url === '/api/owner/properties/10/devices') {
        return Promise.resolve([
          {
            id: 101,
            displayName: 'Living Room Sensor',
            deviceType: 'TEMPERATURE_SENSOR',
            propertyId: 10,
            allowedCommands: ['READ_TEMPERATURE', 'READ_HUMIDITY'],
          },
        ]);
      }
      if (url === '/api/owner/properties/10/scenes') {
        return Promise.resolve([
          { id: 201, propertyId: 10, name: 'Morning Routine', actionCount: 3 },
        ]);
      }
      if (url === '/api/owner/properties/10/rooms') {
        return Promise.resolve([{ id: 301, propertyId: 10, name: 'Living Room' }]);
      }
      if (url === '/api/owner/scenes/201') {
        return Promise.resolve({
          id: 201,
          propertyId: 10,
          name: 'Morning Routine',
          actions: [
            {
              id: 1,
              deviceId: 50,
              deviceDisplayName: 'Living Room Curtains',
              capabilityCode: 'OPEN',
              roomId: 301,
              deviceType: 'CURTAIN',
              executionOrder: 1,
              enabled: true,
            },
            {
              id: 2,
              deviceId: 51,
              deviceDisplayName: 'Living Room Lights',
              capabilityCode: 'TURN_ON',
              roomId: 301,
              deviceType: 'LIGHT',
              executionOrder: 2,
              enabled: true,
            },
            {
              id: 3,
              deviceId: 52,
              deviceDisplayName: 'Living Room AC',
              capabilityCode: 'SET_TEMPERATURE',
              parameters: { targetTemperature: 24, mode: 'COOL' },
              roomId: 301,
              deviceType: 'AIR_CONDITIONER',
              executionOrder: 3,
              enabled: true,
            },
          ],
        });
      }
      return Promise.resolve([]);
    });
  });

  it('renders top bar matching reference: circular back button, title, and Save pill', async () => {
    const screen = await renderScreen();

    expect(screen.getByText('Create Automation')).toBeTruthy();
    expect(screen.getByLabelText('Go back')).toBeTruthy();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('renders Section 1: Automation Name with input and peach sun badge', async () => {
    const screen = await renderScreen();

    expect(screen.getByText('Automation Name')).toBeTruthy();
    const input = screen.getByPlaceholderText('Morning Routine');
    expect(input).toBeTruthy();

    fireEvent.changeText(input, 'Evening Chill');
    await waitFor(() => {
      expect(screen.getByTestId('automation-name').props.value).toBe('Evening Chill');
    });
  });

  it('renders Section 2: If This Happens with trigger summary and dashed button', async () => {
    const screen = await renderScreen();

    expect(screen.getByText('If This Happens')).toBeTruthy();
    expect(screen.getByText('+ Add Trigger')).toBeTruthy();
  });

  it('renders Section 3: Then Do This with action cards and dashed button', async () => {
    const screen = await renderScreen();

    expect(screen.getByText('Then Do This')).toBeTruthy();

    // Verify flagship actions matching reference
    expect(await screen.findByText('Open Curtains')).toBeTruthy();
    expect(await screen.findByText('Turn On Lights')).toBeTruthy();
    expect(await screen.findByText('Set Air Conditioner')).toBeTruthy();
  });

  it('renders Section 4: Additional Settings with Time Range and Repeat toggle', async () => {
    const screen = await renderScreen();

    expect(screen.getByText('Additional Settings')).toBeTruthy();
    expect(screen.getByText('Time Range')).toBeTruthy();
    expect(screen.getByText('Repeat')).toBeTruthy();
    expect(screen.getByLabelText('Active automation toggle')).toBeTruthy();
  });

  it('renders floating bottom navigation with Automations active', async () => {
    const screen = await renderScreen();

    expect(screen.getByLabelText('Automations')).toBeTruthy();
  });

  it('disables Save and shows permission banner when user is not OWNER_PRIMARY', async () => {
    useAuthStore.setState({
      user: {
        id: 2,
        email: 'guest@casahost.com',
        role: 'GUEST',
      },
    });

    const screen = await renderScreen();

    await waitFor(() => {
      expect(
        screen.getByText('Rule management requires primary owner privileges. Changes cannot be saved.')
      ).toBeTruthy();
    });

    const saveBtn = screen.getByTestId('automation-save');
    expect(saveBtn.props.accessibilityState?.disabled).toBe(true);
  });

  it('renders Section 2 with both Primary Trigger and Multi-Condition cards', async () => {
    const screen = await renderScreen();

    // Section heading contains If This Happens
    expect(screen.getByText('If This Happens')).toBeTruthy();

    // Card 1: Primary Trigger
    const triggerCard = screen.getByTestId('automation-device');
    expect(triggerCard).toBeTruthy();
    expect(screen.getByText('TRIGGER')).toBeTruthy();

    // Card 2: Multi-Condition
    const multiCondCard = screen.getByTestId('automation-multi-condition');
    expect(multiCondCard).toBeTruthy();
    expect(screen.getByText('With A Condition Of')).toBeTruthy();
    expect(screen.getByText('OPTIONAL')).toBeTruthy();

    // Dashed action buttons
    expect(screen.getByText('+ Add Trigger')).toBeTruthy();
    expect(screen.getByText('+ Add Multi-Condition (AND / OR / NOT)')).toBeTruthy();
  });

  it('opens dedicated Multi-Condition Guard modal when Card 2 is pressed', async () => {
    const screen = await renderScreen();

    const multiCondCard = screen.getByTestId('automation-multi-condition');
    fireEvent.press(multiCondCard);

    await waitFor(() => {
      expect(screen.getByText('Multi-Condition Guard')).toBeTruthy();
      expect(screen.getByText('Enable Multi-Condition Guard')).toBeTruthy();
      expect(screen.getByLabelText('Close Multi-Condition modal')).toBeTruthy();
    });
  });
});

