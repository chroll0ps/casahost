/**
 * CASAHOST Owner Mobile — M6-R2 Schedule Directory Screen Tests
 * 
 * Verifies:
 * - Schedule Directory rendering with mock schedules
 * - Active / Disabled / All filter chip behavior
 * - Front CasaToggle execution of versioned PUT update
 * - Swipe-left Delete action and confirmation notch
 * - Empty state when property has no schedules
 * - Error state with retry
 */

import React from 'react';
import { act, render, renderHook, waitFor, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../api/client';
import { NormalizedApiError } from '../api/errors';
import { useAppStore } from '../state/app-store';
import { ScheduleScreen } from '../screens/schedules/ScheduleScreen';
import { CommandFeedbackProvider } from '../components/feedback/CommandFeedbackContext';
import { useUpdateSchedule } from '../hooks/useSchedules';
import { scheduleKeys } from '../state/schedule-keys';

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

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      canGoBack: jest.fn(() => true),
      addListener: jest.fn(() => jest.fn()),
      dispatch: jest.fn(),
    }),
  };
});

const mockGet = apiClient.get as jest.Mock;
const mockPut = apiClient.put as jest.Mock;
const mockDelete = apiClient.delete as jest.Mock;

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const mockProperty = {
  id: 4,
  name: 'Villa Oceanic',
  status: 'ACTIVE',
};

const mockSchedule1 = {
  id: 101,
  propertyId: 4,
  propertyName: 'Villa Oceanic',
  sceneId: 21,
  sceneName: 'Morning Sunrise',
  sceneIconKey: 'sun',
  sceneActionCount: 3,
  name: 'Morning Wakeup',
  description: 'Gradual lights and gentle climate in the master bedroom',
  iconKey: 'sun',
  enabled: true,
  timezone: 'UTC',
  recurrenceType: 'WEEKDAYS' as const,
  localTime: '07:30:00',
  startDate: '2026-09-01',
  daysOfWeek: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
  nextRunAt: '2026-09-12T07:30:00Z',
  lastRunAt: '2026-09-11T07:30:00Z',
  version: 3,
};

const mockSchedule2 = {
  id: 102,
  propertyId: 4,
  propertyName: 'Villa Oceanic',
  sceneId: 22,
  sceneName: 'Cinema Experience',
  sceneIconKey: 'film',
  sceneActionCount: 5,
  name: 'Movie Night',
  description: 'Dim living room lights and activate projector scene',
  iconKey: 'film',
  enabled: false,
  timezone: 'UTC',
  recurrenceType: 'WEEKENDS' as const,
  localTime: '21:00:00',
  startDate: '2026-09-01',
  daysOfWeek: ['SATURDAY', 'SUNDAY'],
  nextRunAt: null,
  lastRunAt: null,
  version: 1,
};

async function renderScheduleScreen() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });

  return await render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={client}>
        <CommandFeedbackProvider>
          <ScheduleScreen />
        </CommandFeedbackProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

describe('M6-R2 ScheduleScreen Directory Component', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.getState().resetState();
    useAppStore.getState().setSelectedPropertyId(4);

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([mockSchedule1, mockSchedule2]);
      if (url === '/api/owner/schedules/101') return Promise.resolve(mockSchedule1);
      if (url === '/api/owner/schedules/102') return Promise.resolve(mockSchedule2);
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  it('renders property schedules with name, linked scene, timing, and front toggle', async () => {
    const { findByText, getByTestId } = await renderScheduleScreen();

    expect(await findByText('Morning Wakeup')).toBeTruthy();
    expect(await findByText('Runs Morning Sunrise')).toBeTruthy();
    expect(await findByText('Weekdays · 7:30 AM')).toBeTruthy();

    expect(getByTestId('schedule-toggle-101')).toBeTruthy();

    expect(await findByText('Movie Night')).toBeTruthy();
    expect(await findByText('Runs Cinema Experience')).toBeTruthy();
    expect(await findByText('Weekends · 9:00 PM')).toBeTruthy();
    expect(getByTestId('schedule-toggle-102')).toBeTruthy();
  });

  it('filters schedules by ACTIVE and DISABLED states', async () => {
    const { findByText, queryByText, getByTestId } = await renderScheduleScreen();

    expect(await findByText('Morning Wakeup')).toBeTruthy();
    expect(await findByText('Movie Night')).toBeTruthy();

    // Click Active filter
    fireEvent.press(getByTestId('schedule-filter-active'));
    await waitFor(() => {
      expect(queryByText('Morning Wakeup')).toBeTruthy();
      expect(queryByText('Movie Night')).toBeNull();
    });

    // Click Disabled filter
    fireEvent.press(getByTestId('schedule-filter-disabled'));
    await waitFor(() => {
      expect(queryByText('Morning Wakeup')).toBeNull();
      expect(queryByText('Movie Night')).toBeTruthy();
    });

    // Click All filter
    fireEvent.press(getByTestId('schedule-filter-all'));
    await waitFor(() => {
      expect(queryByText('Morning Wakeup')).toBeTruthy();
      expect(queryByText('Movie Night')).toBeTruthy();
    });
  });

  it('triggers versioned PUT mutation when front toggle is pressed', async () => {
    mockPut.mockResolvedValueOnce({
      ...mockSchedule1,
      enabled: false,
      version: 4,
    });

    const { findByTestId } = await renderScheduleScreen();
    const toggle = await findByTestId('schedule-toggle-101');
    fireEvent.press(toggle);

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        '/api/owner/schedules/101',
        expect.objectContaining({
          propertyId: 4,
          sceneId: 21,
          name: 'Morning Wakeup',
          enabled: false,
          version: 3,
        })
      );
    });
  });

  it('dispatches from a cached detail without treating the detail object as a directory list', async () => {
    mockPut.mockResolvedValue({ ...mockSchedule1, enabled: false, version: 4 });
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } });
    client.setQueryData(scheduleKeys.byProperty(4), [mockSchedule1]);
    client.setQueryData(scheduleKeys.detail(4, 101), mockSchedule1);

    const { result } = await renderHook(() => useUpdateSchedule(4), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await act(async () => {
      result.current.mutateToggle(101, false);
    });

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith('/api/owner/schedules/101', expect.objectContaining({
        enabled: false,
        version: 3,
      }));
    });
  });

  it('refreshes the authoritative version before toggling after a realtime update', async () => {
    const latestSchedule = { ...mockSchedule1, version: 8 };
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([mockSchedule1, mockSchedule2]);
      if (url === '/api/owner/schedules/101') return Promise.resolve(latestSchedule);
      return Promise.resolve([]);
    });
    mockPut.mockResolvedValueOnce({ ...latestSchedule, enabled: false, version: 9 });

    const { findByTestId } = await renderScheduleScreen();
    fireEvent.press(await findByTestId('schedule-toggle-101'));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        '/api/owner/schedules/101',
        expect.objectContaining({ enabled: false, version: 8 })
      );
    });
  });

  it('keeps the switch server-authoritative while an enable request is pending', async () => {
    const disabledSchedule = {
      ...mockSchedule2,
      startDate: '2099-01-01',
      recurrenceType: 'DAILY' as const,
      localTime: '08:00:00',
      nextRunAt: null,
    };
    let currentServerSchedule = disabledSchedule;
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([mockSchedule1, currentServerSchedule]);
      if (url === '/api/owner/schedules/102') return Promise.resolve(currentServerSchedule);
      return Promise.resolve([]);
    });

    let releaseUpdate!: (value: typeof disabledSchedule) => void;
    mockPut.mockImplementationOnce(
      () => new Promise<typeof disabledSchedule>((resolve) => {
        releaseUpdate = resolve;
      })
    );

    const { findByTestId, getByTestId } = await renderScheduleScreen();
    fireEvent.press(await findByTestId('schedule-toggle-102'));

    await waitFor(() => expect(mockPut).toHaveBeenCalled());
    // A failed or still-pending request must never look like a confirmed enable.
    expect(getByTestId('schedule-toggle-102').props.accessibilityState?.checked).toBe(false);

    await act(async () => {
      currentServerSchedule = { ...disabledSchedule, enabled: true, version: 2 };
      releaseUpdate(currentServerSchedule);
    });
    await waitFor(() => {
      expect(getByTestId('schedule-toggle-102').props.accessibilityState?.checked).toBe(true);
    });
  });

  it('recovers once when the server reports a stale schedule version', async () => {
    const firstDetail = { ...mockSchedule1, version: 8 };
    const refreshedDetail = { ...mockSchedule1, version: 9 };
    let detailReads = 0;
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([mockSchedule1, mockSchedule2]);
      if (url === '/api/owner/schedules/101') {
        detailReads += 1;
        return Promise.resolve(detailReads === 1 ? firstDetail : refreshedDetail);
      }
      return Promise.resolve([]);
    });
    mockPut
      .mockRejectedValueOnce({
        statusCode: 409,
        message: 'Schedule was changed by another request',
      })
      .mockResolvedValueOnce({ ...refreshedDetail, enabled: false, version: 10 });

    const { findByTestId } = await renderScheduleScreen();
    fireEvent.press(await findByTestId('schedule-toggle-101'));

    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2));
    expect(mockPut.mock.calls[0][1]).toEqual(expect.objectContaining({ enabled: false, version: 8 }));
    expect(mockPut.mock.calls[1][1]).toEqual(expect.objectContaining({ enabled: false, version: 9 }));
  });

  it('confirms the saved state before showing an error when the PUT response is lost', async () => {
    const disabledSchedule = {
      ...mockSchedule2,
      startDate: '2099-01-01',
      recurrenceType: 'DAILY' as const,
      localTime: '08:00:00',
      nextRunAt: null,
    };
    let currentServerSchedule = disabledSchedule;
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([mockSchedule1, currentServerSchedule]);
      if (url === '/api/owner/schedules/102') return Promise.resolve(currentServerSchedule);
      return Promise.resolve([]);
    });
    mockPut.mockImplementationOnce(async () => {
      currentServerSchedule = { ...disabledSchedule, enabled: true, version: 2 };
      throw new Error('The response was lost after the schedule was saved.');
    });

    const { findByTestId, getByTestId, queryByText } = await renderScheduleScreen();
    fireEvent.press(await findByTestId('schedule-toggle-102'));

    await waitFor(() => {
      expect(getByTestId('schedule-toggle-102').props.accessibilityState?.checked).toBe(true);
    });
    expect(queryByText('Couldn’t change schedule')).toBeNull();
  });

  it('reconciles an Axios timeout after the server has already committed the toggle', async () => {
    const disabledSchedule = {
      ...mockSchedule2,
      startDate: '2099-01-01',
      recurrenceType: 'DAILY' as const,
      localTime: '08:00:00',
      nextRunAt: null,
    };
    let currentServerSchedule = disabledSchedule;
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([mockSchedule1, currentServerSchedule]);
      if (url === '/api/owner/schedules/102') return Promise.resolve(currentServerSchedule);
      return Promise.resolve([]);
    });
    mockPut.mockImplementationOnce(async () => {
      currentServerSchedule = { ...disabledSchedule, enabled: true, version: 2 };
      throw new NormalizedApiError({
        code: 'TIMEOUT',
        message: 'The request took too long to complete.',
        statusCode: 408,
      });
    });

    const { findByTestId, getByTestId, queryByText } = await renderScheduleScreen();
    fireEvent.press(await findByTestId('schedule-toggle-102'));

    await waitFor(() => {
      expect(getByTestId('schedule-toggle-102').props.accessibilityState?.checked).toBe(true);
    });
    expect(queryByText('Couldn’t change schedule')).toBeNull();
  });

  it('opens authoritative Schedule Details on a normal card tap while preserving swipe actions', async () => {
    const { findByLabelText } = await renderScheduleScreen();
    fireEvent.press(await findByLabelText('Morning Wakeup schedule card'));

    expect(mockNavigate).toHaveBeenCalledWith('ScheduleDetails', {
      scheduleId: 101,
      propertyId: 4,
    });
  });

  it('provides a View action beside Edit and Delete for the swipe menu', async () => {
    const { findByLabelText } = await renderScheduleScreen();

    fireEvent.press(await findByLabelText('View Morning Wakeup'));

    expect(mockNavigate).toHaveBeenCalledWith('ScheduleDetails', {
      scheduleId: 101,
      propertyId: 4,
    });
  });

  it('shows a dedicated info affordance for a disabled schedule whose time has passed', async () => {
    const passedDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const pastSchedule = {
      ...mockSchedule2,
      name: 'Past schedule',
      recurrenceType: 'ONCE' as const,
      localTime: '08:00:00',
      startDate: passedDate,
      endDate: undefined,
      daysOfWeek: undefined,
      nextRunAt: null,
    };

    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([pastSchedule]);
      return Promise.resolve([]);
    });

    const { findByTestId } = await renderScheduleScreen();
    expect(await findByTestId('schedule-past-info-102')).toBeTruthy();
    const toggle = await findByTestId('schedule-toggle-102');
    expect(toggle.props.accessibilityState?.disabled).toBe(true);
    fireEvent.press(toggle);
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('opens delete confirmation notch when delete action is pressed and cancels cleanly', async () => {
    const { findByText, getByLabelText, queryByText } = await renderScheduleScreen();
    expect(await findByText('Morning Wakeup')).toBeTruthy();

    // Find the swipe delete button
    const deleteBtn = getByLabelText('Delete Morning Wakeup');
    fireEvent.press(deleteBtn);

    // Confirmation notch appears
    expect(await findByText('Delete schedule?')).toBeTruthy();
    expect(await findByText('This schedule will no longer run.')).toBeTruthy();

    // Cancel delete
    const cancelBtn = getByLabelText('Cancel delete');
    fireEvent.press(cancelBtn);

    await waitFor(() => {
      expect(queryByText('Delete schedule?')).toBeNull();
    });
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('executes DELETE /api/owner/schedules/{id} on confirmed delete', async () => {
    mockDelete.mockResolvedValueOnce(undefined);
    const { findByText, getByLabelText, findByLabelText } = await renderScheduleScreen();
    expect(await findByText('Morning Wakeup')).toBeTruthy();

    const deleteBtn = getByLabelText('Delete Morning Wakeup');
    fireEvent.press(deleteBtn);

    const confirmBtn = await findByLabelText('Confirm delete');
    fireEvent.press(confirmBtn);

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('/api/owner/schedules/101');
    });
  });

  it('renders empty state when property has no schedules', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const { findByText } = await renderScheduleScreen();
    expect(await findByText('No schedules yet')).toBeTruthy();
    expect(
      await findByText('Run your Scenes automatically at the time that suits you.')
    ).toBeTruthy();
  });

  it('renders error state and allows retry on failure', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/api/owner/properties') return Promise.resolve([mockProperty]);
      if (url === '/api/owner/schedules') return Promise.reject(new Error('Network error'));
      return Promise.resolve([]);
    });

    const { findByText, getByText } = await renderScheduleScreen();
    expect(await findByText("Schedules couldn't be loaded.")).toBeTruthy();
    expect(await findByText('Please check your connection and try again.')).toBeTruthy();

    // Verify retry button exists
    const retryBtn = getByText('Try Again');
    expect(retryBtn).toBeTruthy();
  });
});
