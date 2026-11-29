import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiClient } from '../api/client';
import { ActivityScreen } from '../screens/activity/ActivityScreen';
import { useAppStore } from '../state/app-store';
import { activityKeys } from '../state/activity-keys';
import { OwnerActivitySummaryResponse } from '../types/activity';
import { ACTIVITY_FILTERS, activityDayLabel, activityDaySections, activityDirectoryTime, directoryOutcomeLabel } from '../utils/activity-directory';

jest.mock('../api/client', () => ({ apiClient: { get: jest.fn() } }));
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
}));

const mockGet = apiClient.get as jest.Mock;
const item = (patch: Partial<OwnerActivitySummaryResponse> = {}): OwnerActivitySummaryResponse => ({
  activityKey: 'DEVICE:12', category: 'DEVICE', origin: 'MANUAL', outcome: 'COMPLETED',
  title: 'Reading lamp', summary: 'Turned on', contextLabel: 'Library', actorLabel: 'You',
  occurredAt: new Date(2026, 8, 12, 12).toISOString(), propertyId: 1, ...patch,
});
const page = (items: OwnerActivitySummaryResponse[], nextCursor: string | null = null) => ({ items, hasMore: nextCursor !== null, nextCursor });
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

describe('M7-R4 canonical Activity directory', () => {
  let client: QueryClient;
  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.setState({ selectedPropertyId: 1 });
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    mockGet.mockImplementation(async (url: string) => url === '/api/owner/properties'
      ? [{ id: 1, name: 'Test property', status: 'ACTIVE' }, { id: 2, name: 'Other property', status: 'ACTIVE' }]
      : page([item()]));
  });
  afterEach(() => client.clear());
  const open = () => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={client}><ActivityScreen /></QueryClientProvider></SafeAreaProvider>);

  it('ACT-M4-02/03/08 renders only canonical backend activity and ALL feed', async () => {
    const screen = await open();
    expect(await screen.findByText('Reading lamp')).toBeTruthy();
    expect(screen.getByText('Turned on')).toBeTruthy();
    expect(screen.getByText('Manual · You')).toBeTruthy();
    expect(screen.getByText('Library')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/1/activity', { params: { category: 'ALL', limit: 20 } });
    expect(screen.queryByText('Motion Detected')).toBeNull();
    expect(screen.queryByText('Unread')).toBeNull();
    expect(mockGet.mock.calls.every(([url]) => !url.includes('/events'))).toBe(true);
  });

  it.each(ACTIVITY_FILTERS.slice(1))('ACT-M4-04–12 $label requests and renders its canonical category', async ({ label, value }) => {
    mockGet.mockImplementation(async (url: string, options?: { params: { category: string } }) => {
      if (url === '/api/owner/properties') return [{ id: 1, name: 'Test property', status: 'ACTIVE' }];
      const category = options?.params.category === 'ALL' ? 'DEVICE' : value as OwnerActivitySummaryResponse['category'];
      return page([item({ category, title: `${category} result`, activityKey: `${category}:22` })]);
    });
    const screen = await open();
    await screen.findByText('DEVICE result');
    await fireEvent.press(screen.getByLabelText(`${label} activity`));
    await screen.findByText(`${value} result`);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/1/activity', { params: { category: value, limit: 20 } });
    expect(screen.getByLabelText(`${label} activity`).props.accessibilityState.selected).toBe(true);
    if (value !== 'DEVICE') expect(screen.queryByText('DEVICE result')).toBeNull();
  });

  it('ACT-M4-18/19/20 forwards the opaque cursor and suppresses overlap', async () => {
    const cursor = 'opaque/+==:do-not-decode';
    mockGet.mockImplementation(async (url: string, options?: { params: { cursor?: string } }) => {
      if (url === '/api/owner/properties') return [{ id: 1, name: 'Test property', status: 'ACTIVE' }];
      return options?.params.cursor ? page([item(), item({ activityKey: 'SCENE:25', category: 'SCENE', title: 'Second page' })]) : page([item()], cursor);
    });
    const screen = await open();
    await screen.findByText('Reading lamp');
    await fireEvent(screen.getByTestId('activity-timeline'), 'onEndReached');
    await screen.findByText('Second page');
    expect(screen.getAllByText('Reading lamp')).toHaveLength(1);
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/1/activity', { params: { category: 'ALL', limit: 20, cursor } });
  });

  it('ACT-M4-21/34 next-page failure preserves rows and deliberate retry recovers', async () => {
    let failure = true;
    mockGet.mockImplementation(async (url: string, options?: { params: { cursor?: string } }) => {
      if (url === '/api/owner/properties') return [{ id: 1, name: 'Test property', status: 'ACTIVE' }];
      if (options?.params.cursor && failure) throw new Error('SQL/private diagnostic must not appear');
      return options?.params.cursor ? page([item({ activityKey: 'DEVICE:26', title: 'Recovered page' })]) : page([item()], 'next');
    });
    const screen = await open();
    await screen.findByText('Reading lamp');
    await fireEvent(screen.getByTestId('activity-timeline'), 'onEndReached');
    await screen.findByText("More activity couldn't be loaded.");
    expect(screen.getByText('Reading lamp')).toBeTruthy();
    expect(screen.queryByText('SQL/private diagnostic must not appear')).toBeNull();
    failure = false;
    await fireEvent.press(screen.getByLabelText('Try loading more activity again'));
    expect(await screen.findByText('Recovered page')).toBeTruthy();
  });

  it('ACT-M4-22/23/24 property switch keeps category but restarts query without old rows/cursor', async () => {
    mockGet.mockImplementation(async (url: string) => url === '/api/owner/properties'
      ? [{ id: 1, name: 'Test property', status: 'ACTIVE' }, { id: 2, name: 'Other property', status: 'ACTIVE' }]
      : page([item({ propertyId: url.includes('/2/') ? 2 : 1, title: url.includes('/2/') ? 'Property B only' : 'Property A only' })]));
    const screen = await open();
    await screen.findByText('Property A only');
    await fireEvent.press(screen.getByLabelText('Scenes activity'));
    await act(() => useAppStore.setState({ selectedPropertyId: 2 }));
    await screen.findByText('Property B only');
    expect(screen.queryByText('Property A only')).toBeNull();
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/2/activity', { params: { category: 'SCENE', limit: 20 } });
  });

  it('ACT-M4-25/26 reconciles the same key from Running to Completed on invalidation', async () => {
    let outcome: OwnerActivitySummaryResponse['outcome'] = 'RUNNING';
    mockGet.mockImplementation(async (url: string) => url === '/api/owner/properties'
      ? [{ id: 1, name: 'Test property', status: 'ACTIVE' }] : page([item({ outcome })]));
    const screen = await open();
    await screen.findByText('Running');
    outcome = 'COMPLETED';
    await act(async () => { await client.invalidateQueries({ queryKey: activityKeys.property(1) }); });
    await screen.findByText('Completed');
    expect(screen.getAllByTestId('activity-card-DEVICE:12')).toHaveLength(1);
    expect(screen.queryByText('Running')).toBeNull();
  });

  it('ACT-M4-27 unrelated property invalidation does not reload the visible feed', async () => {
    const screen = await open();
    await screen.findByText('Reading lamp');
    mockGet.mockClear();
    await act(async () => { await client.invalidateQueries({ queryKey: activityKeys.property(2) }); });
    expect(mockGet).not.toHaveBeenCalled();
    expect(screen.getByText('Reading lamp')).toBeTruthy();
  });

  it('ACT-M4-29 retains the hero and timeline skeleton during initial loading', async () => {
    mockGet.mockReturnValue(new Promise(() => undefined));
    const screen = await open();
    expect(screen.getByTestId('activity-skeleton')).toBeTruthy();
    expect(screen.queryByText('No activity yet')).toBeNull();
  });

  it('ACT-M4-30 shows truthful empty and category-empty states', async () => {
    mockGet.mockImplementation(async (url: string) => url === '/api/owner/properties' ? [{ id: 1, name: 'Test property', status: 'ACTIVE' }] : page([]));
    const screen = await open();
    await screen.findByText('No activity yet');
    await fireEvent.press(screen.getByLabelText('Scenes activity'));
    expect(await screen.findByText('No Scene activity yet')).toBeTruthy();
  });

  it('ACT-M4-31/32 initial safe error supports retry', async () => {
    let failure = true;
    mockGet.mockImplementation(async (url: string) => {
      if (url === '/api/owner/properties') return [{ id: 1, name: 'Test property', status: 'ACTIVE' }];
      if (failure) throw new Error('Internal API error');
      return page([item()]);
    });
    const screen = await open();
    await screen.findByText("Activity couldn't be loaded.");
    expect(screen.queryByText('Internal API error')).toBeNull();
    failure = false;
    await fireEvent.press(screen.getByText('Try Again'));
    expect(await screen.findByText('Reading lamp')).toBeTruthy();
  });

  it('ACT-M4-33 prevents duplicate load-more requests while a page is pending', async () => {
    mockGet.mockImplementation(async (url: string, options?: { params: { cursor?: string } }) => {
      if (url === '/api/owner/properties') return [{ id: 1, name: 'Test property', status: 'ACTIVE' }];
      if (options?.params.cursor) return new Promise(() => undefined);
      return page([item()], 'next');
    });
    const screen = await open();
    await screen.findByText('Reading lamp');
    await fireEvent(screen.getByTestId('activity-timeline'), 'onEndReached');
    await fireEvent(screen.getByTestId('activity-timeline'), 'onEndReached');
    expect(await screen.findByTestId('activity-loading-more')).toBeTruthy();
    expect(mockGet.mock.calls.filter(([, options]) => options?.params?.cursor === 'next')).toHaveLength(1);
  });

  it('refreshes backend truth without clearing existing rows', async () => {
    const screen = await open();
    await screen.findByText('Reading lamp');
    await fireEvent.press(screen.getByLabelText('Refresh activity'));
    await waitFor(() => expect(mockGet.mock.calls.filter(([url]) => url.includes('/activity'))).toHaveLength(2));
    expect(screen.getByText('Reading lamp')).toBeTruthy();
  });
});

describe('M7-R4 date and identity presentation', () => {
  const now = new Date(2026, 8, 12, 0, 15);
  it('ACT-M4-14 groups today by local calendar date', () => expect(activityDayLabel(new Date(2026, 8, 12, 0, 5).toISOString(), now)).toBe('Today'));
  it('ACT-M4-15 groups yesterday across midnight', () => expect(activityDayLabel(new Date(2026, 8, 11, 23, 55).toISOString(), now)).toBe('Yesterday'));
  it('ACT-M4-16 localizes older calendar dates', () => expect(activityDayLabel(new Date(2026, 8, 10).toISOString(), now, 'en-US')).toBe('September 10'));
  it('includes year for older years', () => expect(activityDayLabel(new Date(2025, 8, 10).toISOString(), now, 'en-US')).toBe('September 10, 2025'));
  it('does not replace missing/invalid chronology with phone time', () => {
    expect(activityDayLabel(undefined, now)).toBe('Date unavailable');
    expect(activityDirectoryTime('invalid')).toBe('Time unavailable');
  });
  it('ACT-M4-17/20 preserves backend order and suppresses duplicate identities', () => {
    const first = item({ activityKey: 'SCHEDULE:1' });
    const second = item({ activityKey: 'SCENE:2' });
    expect(activityDaySections([page([first, second]), page([second])], 1, now).flatMap((section) => section.data.map((row) => row.activityKey))).toEqual(['SCHEDULE:1', 'SCENE:2']);
  });
  it('excludes a mismatched-property row defensively', () => expect(activityDaySections([page([item({ propertyId: 2 })])], 1, now)).toEqual([]));
  it('does not show cached data without a property', () => expect(activityDaySections([page([item()])], null, now)).toEqual([]));
  it.each(['RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'SKIPPED'] as const)('supplies a textual outcome for %s', (outcome) => {
    expect(directoryOutcomeLabel(item({ outcome }))).toBe(({ RUNNING: 'Running', COMPLETED: 'Completed', PARTIAL: 'Partially completed', FAILED: 'Failed', SKIPPED: 'Skipped' })[outcome]);
  });
});
