import React from 'react';
import { render, renderHook, waitFor, fireEvent, act } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../api/client';
import { automationService } from '../services/automation-service';
import { automationKeys } from '../state/automation-keys';
import { useAppStore } from '../state/app-store';
import { useUpdateAutomation } from '../hooks/useAutomations';
import { AutomationScreen, linkedActionSummary, triggerSummary } from '../screens/automations/AutomationScreen';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    apiClient: {
      get: jest.fn(),
      put: jest.fn(),
    },
  };
});

const mockGet = apiClient.get as jest.Mock;
const mockPut = apiClient.put as jest.Mock;
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate }),
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const automation = {
  id: 12,
  propertyId: 4,
  name: 'Morning Comfort',
  description: 'Keeps the living room welcoming.',
  iconKey: 'sunrise',
  enabled: true,
  triggerType: 'TELEMETRY_THRESHOLD' as const,
  sourceField: 'temperature',
  sourceDeviceName: 'Living Room Sensor',
  comparisonOperator: 'GT' as const,
  comparisonValue: 25,
  sceneId: 91,
  sceneName: 'Morning Scene',
  version: 3,
  sourceDeviceId: 44,
  cooldownSeconds: 0,
};

function renderAutomation() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={client}>
        <AutomationScreen />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

describe('M5-R2 Automation Directory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.getState().resetState();
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([{ id: 4, name: 'Villa Casa', status: 'ACTIVE' }]);
      if (url === '/api/owner/rules') return Promise.resolve([automation]);
      if (url === '/api/owner/rule-executions') return Promise.resolve({ content: [], totalElements: 0 });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  it('uses property-scoped Rule and execution contracts', async () => {
    await automationService.getAutomationsForProperty(4);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/rules', { params: { propertyId: 4 } });
    await automationService.getExecutionsForProperty(4, { page: 0, limit: 5 });
    expect(mockGet).toHaveBeenCalledWith('/api/owner/rule-executions', {
      params: { propertyId: 4, ruleId: undefined, page: 0, limit: 5 },
    });
  });

  it('keeps automation cache keys isolated by property', () => {
    expect(automationKeys.byProperty(4)).not.toEqual(automationKeys.byProperty(5));
    expect(automationKeys.detail(4, 12)).not.toEqual(automationKeys.detail(5, 12));
  });

  it('renders backend name, enabled state, human trigger and linked Scene', async () => {
    const screen = await renderAutomation();
    expect(await screen.findByText('Morning Comfort')).toBeTruthy();
    expect(await screen.findByText('When temperature in Living Room Sensor rises above 25°C')).toBeTruthy();
    expect(await screen.findByText('Runs Morning Scene')).toBeTruthy();
    expect(screen.getByTestId('automation-toggle-12')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/owner/rules', { params: { propertyId: 4 } });
  });

  it('uses the sibling Schedule hero hierarchy with analytics-only artwork', async () => {
    const screen = await renderAutomation();
    expect(await screen.findByTestId('automation-hero-analytics')).toBeTruthy();
    expect(screen.getByText('CASAHOST AUTOMATIONS')).toBeTruthy();
    expect(screen.getAllByText('Automations').length).toBeGreaterThanOrEqual(1);
    // The hero no longer renders a connected-action/icon composition.
    expect(screen.queryByTestId('automation-hero-visual')).toBeNull();
    expect(screen.queryByTestId('automation-hero-icon')).toBeNull();
  });

  it('does not invent linked actions when Scene data is absent', () => {
    expect(linkedActionSummary({ ...automation, sceneName: null })).toBe('Linked scene unavailable');
    expect(triggerSummary({ ...automation, sourceDeviceName: null })).toBe('Trigger details unavailable');
  });

  it('filters by actual enabled state without creating a scheduled category', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([{ id: 4, name: 'Villa Casa', status: 'ACTIVE' }]);
      if (url === '/api/owner/rules') return Promise.resolve([automation, { ...automation, id: 13, name: 'Good Night', enabled: false }]);
      if (url === '/api/owner/rule-executions') return Promise.resolve({ content: [], totalElements: 0 });
      return Promise.resolve([]);
    });
    const screen = await renderAutomation();
    expect(await screen.findByText('Good Night')).toBeTruthy();
    fireEvent.press(screen.getByTestId('automation-filter-active'));
    await waitFor(() => {
      expect(screen.queryByText('Good Night')).toBeNull();
      expect(screen.getByText('Morning Comfort')).toBeTruthy();
    });
  });

  it('sends one versioned PUT lifecycle update and does not optimistically mutate the list', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([{ id: 4, name: 'Villa Casa', status: 'ACTIVE' }]);
      if (url === '/api/owner/rules') return Promise.resolve([automation]);
      if (url === '/api/owner/rules/12') return Promise.resolve({ ...automation, conditionTree: null });
      if (url === '/api/owner/rule-executions') return Promise.resolve({ content: [], totalElements: 0 });
      return Promise.resolve([]);
    });
    mockPut.mockResolvedValue({ ...automation, enabled: false, version: 4 });
    const screen = await renderAutomation();
    const toggle = await screen.findByTestId('automation-toggle-12');
    fireEvent.press(toggle);
    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith('/api/owner/rules/12', expect.objectContaining({
        propertyId: 4,
        enabled: false,
        version: 3,
      }));
    });
  });

  it('dispatches from a cached detail without treating the detail object as a directory list', async () => {
    mockPut.mockResolvedValue({ ...automation, enabled: false, version: 4 });
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } });
    client.setQueryData(automationKeys.byProperty(4), [automation]);
    client.setQueryData(automationKeys.detail(4, 12), { ...automation, conditionTree: null });

    const { result } = await renderHook(() => useUpdateAutomation(4), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await act(async () => {
      result.current.mutateToggle(12, false);
    });

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith('/api/owner/rules/12', expect.objectContaining({
        enabled: false,
        version: 3,
      }));
    });
  });
});
