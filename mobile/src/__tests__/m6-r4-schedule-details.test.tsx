/** Focused M6-R4 coverage for the authoritative schedule details surface. */

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ScheduleDetailsScreen } from '../screens/schedules/ScheduleDetailsScreen';
import { useAppStore } from '../state/app-store';
import { CommandFeedbackProvider } from '../components/feedback/CommandFeedbackContext';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockRefetch = jest.fn();
const mockMutateToggle = jest.fn();
const mockMutateAsync = jest.fn();
let mockRouteParams = { scheduleId: 42, propertyId: 4 };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useRoute: () => ({ params: mockRouteParams }),
  };
});

jest.mock('../hooks/useProperties', () => ({
  useOwnerProperties: () => ({ data: [{ id: 4, name: 'Villa Oceanic' }], isLoading: false }),
}));

jest.mock('../hooks/useScenes', () => ({
  useOwnerScene: jest.fn(),
}));

jest.mock('../hooks/useSchedules', () => ({
  useOwnerSchedule: jest.fn(),
  useOwnerScheduleRuns: jest.fn(),
  useUpdateSchedule: () => ({ isPending: false, mutateToggle: mockMutateToggle }),
  useDeleteSchedule: () => ({ isPending: false, mutateAsync: mockMutateAsync }),
}));

const { useOwnerScene } = jest.requireMock('../hooks/useScenes') as {
  useOwnerScene: jest.Mock;
};
const {
  useOwnerSchedule,
  useOwnerScheduleRuns,
} = jest.requireMock('../hooks/useSchedules') as {
  useOwnerSchedule: jest.Mock;
  useOwnerScheduleRuns: jest.Mock;
};

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const schedule = {
  id: 42,
  propertyId: 4,
  sceneId: 9,
  sceneName: 'Evening Welcome',
  name: 'Evening Welcome',
  description: 'A calm welcome at sunset',
  iconKey: 'sunset',
  enabled: true,
  timezone: 'Africa/Casablanca',
  recurrenceType: 'WEEKDAYS' as const,
  localTime: '18:30:00',
  startDate: '2099-01-02',
  endDate: '2099-01-31',
  daysOfWeek: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] as const,
  nextRunAt: '2099-01-04T18:30:00+01:00',
  lastRunAt: '2098-12-30T18:30:00+01:00',
  version: 2,
};

async function renderDetails() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return await render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <QueryClientProvider client={queryClient}>
        <CommandFeedbackProvider>
          <ScheduleDetailsScreen />
        </CommandFeedbackProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

describe('M6-R4 ScheduleDetailsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = { scheduleId: 42, propertyId: 4 };
    useAppStore.getState().resetState();
    useAppStore.getState().setSelectedPropertyId(4);
    useOwnerSchedule.mockReturnValue({ data: schedule, isLoading: false, isError: false, refetch: mockRefetch });
    useOwnerScene.mockReturnValue({
      data: {
        id: 9,
        propertyId: 4,
        name: 'Evening Welcome',
        description: 'Lights and comfort for the evening.',
        iconKey: 'sunset',
        active: true,
        actionCount: 2,
        actions: [
          { id: 1, deviceDisplayName: 'Living room lights', deviceKey: 'living-room-light-01', capabilityCode: 'TURN_ON', enabled: true },
          { id: 2, deviceDisplayName: null, deviceKey: 'ac-technical-key', capabilityCode: 'SET_TEMPERATURE', enabled: true },
        ],
      },
      isLoading: false,
      isError: false,
    });
    useOwnerScheduleRuns.mockReturnValue({
      data: {
        content: [
          { id: 1, scheduleId: 42, propertyId: 4, plannedAt: '2099-01-03T18:30:00+01:00', status: 'PENDING' },
          { id: 2, scheduleId: 42, propertyId: 4, plannedAt: '2099-01-02T18:30:00+01:00', status: 'CLAIMED' },
          { id: 3, scheduleId: 42, propertyId: 4, plannedAt: '2099-01-01T18:30:00+01:00', status: 'TRIGGERED' },
          { id: 4, scheduleId: 42, propertyId: 4, plannedAt: '2098-12-31T18:30:00+01:00', status: 'SUCCESS', completedAt: '2098-12-31T18:30:03+01:00' },
          { id: 5, scheduleId: 42, propertyId: 4, plannedAt: '2098-12-30T18:30:00+01:00', status: 'FAILED', failureCode: 'INTERNAL_CODE', failureMessage: 'The scene could not finish.' },
          { id: 6, scheduleId: 42, propertyId: 4, plannedAt: '2098-12-29T18:30:00+01:00', status: 'SKIPPED' },
        ],
        page: { number: 0, size: 5, totalElements: 6, totalPages: 2 },
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: mockRefetch,
    });
  });

  it('renders authoritative schedule, recurrence, scene actions, and run statuses', async () => {
    const { findAllByText, findByText, queryByText, findByTestId } = await renderDetails();
    expect((await findAllByText('Evening Welcome')).length).toBeGreaterThanOrEqual(2);
    expect(await findByText('Weekdays')).toBeTruthy();
    expect(await findByText('6:30 PM')).toBeTruthy();
    expect((await findAllByText('Africa/Casablanca')).length).toBeGreaterThanOrEqual(1);
    expect(await findByText('Living room lights')).toBeTruthy();
    expect(await findByText('Device action')).toBeTruthy();
    expect(queryByText('ac-technical-key')).toBeNull();
    fireEvent.press(await findByTestId('schedule-execution-history-tab'));
    expect(await findByText('Scheduled')).toBeTruthy();
    expect(await findByText('Preparing')).toBeTruthy();
    expect(await findByText('Running')).toBeTruthy();
    expect(await findByText('Completed')).toBeTruthy();
    expect(await findByText('Failed')).toBeTruthy();
    expect(await findByText('Skipped')).toBeTruthy();
    expect(queryByText('INTERNAL_CODE')).toBeNull();
  });

  it('keeps date-only boundaries as calendar dates and supports bounded history paging', async () => {
    const { getByTestId, findByTestId } = await renderDetails();
    const startDate = await getByTestId('schedule-details-start-date');
    const endDate = await getByTestId('schedule-details-end-date');
    expect(String(startDate.props.children)).toContain('2099');
    expect(String(endDate.props.children)).toContain('2099');
    expect(String(startDate.props.children)).not.toMatch(/:/);
    expect(String(endDate.props.children)).not.toMatch(/:/);
    fireEvent.press(getByTestId('schedule-execution-history-tab'));
    fireEvent.press(await findByTestId('schedule-history-load-more'));
    await waitFor(() => expect(useOwnerScheduleRuns).toHaveBeenLastCalledWith(4, 42, { page: 1, limit: 5 }));
  });

  it('separates schedule details from execution history behind the flagship segments', async () => {
    const { findByTestId, findByText, queryByText } = await renderDetails();
    expect(await findByText('Schedule settings')).toBeTruthy();
    fireEvent.press(await findByTestId('schedule-execution-history-tab'));
    expect(await findByText('Execution history')).toBeTruthy();
    expect(queryByText('Schedule settings')).toBeNull();
    fireEvent.press(await findByTestId('schedule-details-tab'));
    expect(await findByText('Schedule settings')).toBeTruthy();
  });

  it('prevents enabling a passed schedule from Details and provides the information affordance', async () => {
    useOwnerSchedule.mockReturnValue({
      data: { ...schedule, enabled: false, recurrenceType: 'ONCE', startDate: '2000-01-01', endDate: null, nextRunAt: null },
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    });
    const { findByTestId } = await renderDetails();
    const toggle = await findByTestId('schedule-details-toggle');
    expect(toggle.props.accessibilityState?.disabled).toBe(true);
    expect(await findByTestId('schedule-details-past-info')).toBeTruthy();
    fireEvent.press(toggle);
    expect(mockMutateToggle).not.toHaveBeenCalled();
  });

  it('shows a safe property-isolation error for a detail from another property', async () => {
    useOwnerSchedule.mockReturnValue({ data: { ...schedule, propertyId: 99 }, isLoading: false, isError: false, refetch: mockRefetch });
    const { findByText } = await renderDetails();
    expect(await findByText('Schedule unavailable')).toBeTruthy();
  });

  it('navigates to the existing edit contract without adding a new mutation path', async () => {
    const { findByTestId } = await renderDetails();
    fireEvent.press(await findByTestId('schedule-details-edit'));
    expect(mockNavigate).toHaveBeenCalledWith('ScheduleEdit', { scheduleId: 42, propertyId: 4 });
  });
});
