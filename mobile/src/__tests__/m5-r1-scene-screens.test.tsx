import React from 'react';
import { render, waitFor, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../api/client';
import { useAppStore } from '../state/app-store';
import { ScenesScreen } from '../screens/scenes/ScenesScreen';
import { SceneFormScreen } from '../screens/scenes/SceneFormScreen';
import { SceneDetailsScreen } from '../screens/scenes/SceneDetailsScreen';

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
const mockPost = apiClient.post as jest.Mock;
const mockPut = apiClient.put as jest.Mock;
const mockDelete = apiClient.delete as jest.Mock;

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockUseRoute = jest.fn();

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
    useRoute: () => mockUseRoute(),
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

async function renderWithClient(component: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });

  return render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={queryClient}>
        {component}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

describe('M5-R1 Flagship Scenes Screens Suite', () => {
  const mockScene = {
    id: 10,
    propertyId: 1,
    name: 'Evening Chill',
    description: 'Dim living room lights and set AC to 22°C',
    icon: 'sunset',
    active: true,
    version: 1,
    actionCount: 2,
    enabledActionCount: 2,
    actions: [
      {
        id: 101,
        sceneId: 10,
        deviceId: 55,
        deviceDisplayName: 'Living Room Light',
        capabilityCode: 'LIGHT',
        actionType: 'SET_BRIGHTNESS',
        parameters: { brightness: 30 },
        executionOrder: 1,
        enabled: true,
      },
      {
        id: 102,
        sceneId: 10,
        deviceId: 56,
        deviceDisplayName: 'Living Room AC',
        capabilityCode: 'AIR_CONDITIONER',
        actionType: 'SET_TEMPERATURE',
        parameters: { targetTemperature: 22 },
        executionOrder: 2,
        enabled: true,
      },
    ],
  };

  const mockExecutions = {
    content: [
      {
        id: 501,
        sceneId: 10,
        sceneName: 'Evening Chill',
        propertyId: 1,
        status: 'SUCCESS',
        triggeredAt: new Date(Date.now() - 3600000).toISOString(),
        completedAt: new Date(Date.now() - 3598000).toISOString(),
        durationMs: 2000,
        totalActions: 2,
        successfulActions: 2,
        failedActions: 0,
        actionExecutions: [
          {
            id: 801,
            deviceId: 55,
            deviceDisplayName: 'Living Room Light',
            status: 'SUCCESS',
            durationMs: 950,
          },
          {
            id: 802,
            deviceId: 56,
            deviceDisplayName: 'Living Room AC',
            status: 'SUCCESS',
            durationMs: 1050,
          },
        ],
      },
    ],
    totalElements: 1,
    totalPages: 1,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.setState({ selectedPropertyId: 1 });
    mockUseRoute.mockReturnValue({
      name: 'Scenes',
      params: { propertyId: 1 },
    });

    mockGet.mockImplementation((url: string, config?: any) => {
      if (url === '/api/owner/properties') {
        return Promise.resolve([{ id: 1, name: 'Villa Oceanic' }]);
      }
      if (url === '/api/owner/scenes') {
        return Promise.resolve([mockScene]);
      }
      if (url === '/api/owner/scenes/10') {
        return Promise.resolve(mockScene);
      }
      if (url === '/api/owner/scene-executions') {
        return Promise.resolve(mockExecutions);
      }
      if (url === '/api/owner/devices') {
        return Promise.resolve([
          { id: 55, displayName: 'Living Room Light', deviceType: 'LIGHT', roomId: 1 },
          { id: 56, displayName: 'Living Room AC', deviceType: 'AIR_CONDITIONER', roomId: 1 },
        ]);
      }
      if (url === '/api/owner/properties/1/rooms') {
        return Promise.resolve([{ id: 1, name: 'Living Room' }]);
      }
      return Promise.resolve([]);
    });
  });

  describe('ScenesScreen', () => {
    it('renders hero title, search bar, and scene card with action count', async () => {
      const screen = await renderWithClient(<ScenesScreen />);

      await waitFor(() => {
        expect(screen.getAllByText('Scenes').length).toBeGreaterThan(0);
        expect(screen.getByText('Evening Chill')).toBeTruthy();
      });

      expect(screen.getByText('Dim living room lights and set AC to 22°C')).toBeTruthy();
      expect(screen.getByText('2 actions')).toBeTruthy();
    });

    it('navigates to SceneCreate when header + button is pressed', async () => {
      const screen = await renderWithClient(<ScenesScreen />);

      const createBtn = await screen.findByLabelText('Create Scene');
      fireEvent.press(createBtn);

      expect(mockNavigate).toHaveBeenCalledWith('SceneCreate', { propertyId: 1 });
    });

    it('navigates to SceneDetails when scene card is pressed', async () => {
      const screen = await renderWithClient(<ScenesScreen />);

      const card = await screen.findByLabelText('Open Evening Chill');
      fireEvent.press(card);

      expect(mockNavigate).toHaveBeenCalledWith('SceneDetails', {
        propertyId: 1,
        sceneId: 10,
      });
    });

    it('executes scene when Run button is pressed', async () => {
      mockPost.mockResolvedValueOnce({
        executionId: 99,
        sceneId: 10,
        propertyId: 1,
        status: 'SUCCESS',
      });

      const screen = await renderWithClient(<ScenesScreen />);

      const runBtn = await screen.findByTestId('scene-execute-10');
      fireEvent.press(runBtn);

      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          '/api/owner/scenes/10/execute',
          undefined,
          expect.objectContaining({
            headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }),
          })
        );
      });
    });
  });

  describe('SceneFormScreen (Create & Edit)', () => {
    it('renders Create Scene mode and submits new scene', async () => {
      mockUseRoute.mockReturnValue({
        name: 'SceneCreate',
        params: { propertyId: 1 },
      });
      mockPost.mockResolvedValueOnce({
        id: 20,
        propertyId: 1,
        name: 'Morning Sunshine',
        active: true,
        actions: [],
      });

      const screen = await renderWithClient(<SceneFormScreen />);

      await waitFor(() => {
        expect(screen.getByText('Create Scene')).toBeTruthy();
      });

      // Type scene name
      const nameInput = screen.getByPlaceholderText('e.g. Good Night, Relax, Movie Time');
      fireEvent.changeText(nameInput, 'Morning Sunshine');

      await waitFor(() => {
        expect(screen.getByDisplayValue('Morning Sunshine')).toBeTruthy();
      });

      // Submit
      const saveBtn = screen.getByLabelText('Save Scene');
      fireEvent.press(saveBtn);

      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          '/api/owner/scenes',
          expect.objectContaining({
            propertyId: 1,
            name: 'Morning Sunshine',
          })
        );
        expect(mockGoBack).toHaveBeenCalled();
      });
    });

    it('renders Edit Scene mode with pre-filled values and submits update with version', async () => {
      mockUseRoute.mockReturnValue({
        name: 'SceneEdit',
        params: { propertyId: 1, sceneId: 10 },
      });
      mockPut.mockResolvedValueOnce({
        ...mockScene,
        name: 'Evening Chill V2',
        version: 2,
      });

      const screen = await renderWithClient(<SceneFormScreen />);

      await waitFor(() => {
        expect(screen.getByText('Edit Scene')).toBeTruthy();
      });

      const nameInput = await screen.findByDisplayValue('Evening Chill');
      fireEvent.changeText(nameInput, 'Evening Chill V2');

      await waitFor(() => {
        expect(screen.getByDisplayValue('Evening Chill V2')).toBeTruthy();
      });

      const saveBtn = screen.getByLabelText('Save Scene');
      fireEvent.press(saveBtn);

      await waitFor(() => {
        expect(mockPut).toHaveBeenCalledWith(
          '/api/owner/scenes/10',
          expect.objectContaining({
            name: 'Evening Chill V2',
            version: 1,
          })
        );
        expect(mockGoBack).toHaveBeenCalled();
      });
    });
  });

  describe('SceneDetailsScreen', () => {
    beforeEach(() => {
      mockUseRoute.mockReturnValue({
        name: 'SceneDetails',
        params: { propertyId: 1, sceneId: 10 },
      });
    });

    it('renders hero analytics shelf and action list', async () => {
      const screen = await renderWithClient(<SceneDetailsScreen />);

      await waitFor(() => {
        expect(screen.getByText('Evening Chill')).toBeTruthy();
      });

      // Hero analytics
      expect(screen.getByText('TOTAL RUNS')).toBeTruthy();
      expect(screen.getByText('SUCCESS RATE')).toBeTruthy();
      expect(screen.getByText('AVG DURATION')).toBeTruthy();
      expect(screen.getByText('TARGET DEVICES')).toBeTruthy();

      // Actions list
      expect(screen.getByText('Living Room Light')).toBeTruthy();
      expect(screen.getByText('Living Room AC')).toBeTruthy();
    });

    it('navigates to SceneEdit when edit button is pressed', async () => {
      const screen = await renderWithClient(<SceneDetailsScreen />);

      const editBtn = await screen.findByLabelText('Edit Scene');
      fireEvent.press(editBtn);

      expect(mockNavigate).toHaveBeenCalledWith('SceneEdit', {
        propertyId: 1,
        sceneId: 10,
      });
    });

    it('switches to Activity History tab and displays past executions', async () => {
      const screen = await renderWithClient(<SceneDetailsScreen />);

      await waitFor(() => {
        expect(screen.getByText('Activity History')).toBeTruthy();
      });

      const historyTab = screen.getByText('Activity History');
      fireEvent.press(historyTab);

      await waitFor(() => {
        expect(screen.getByText('Execution Log #501')).toBeTruthy();
      });
    });

    it('triggers scene execution from details screen', async () => {
      mockPost.mockResolvedValueOnce({
        executionId: 502,
        sceneId: 10,
        propertyId: 1,
        status: 'SUCCESS',
      });

      const screen = await renderWithClient(<SceneDetailsScreen />);

      const runBtn = await screen.findByText('Run Scene Now');
      fireEvent.press(runBtn);

      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          '/api/owner/scenes/10/execute',
          undefined,
          expect.objectContaining({
            headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }),
          })
        );
      });
    });
  });
});
