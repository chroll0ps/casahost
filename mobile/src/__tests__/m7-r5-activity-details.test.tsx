import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiClient } from '../api/client';
import { ActivityDetailsScreen } from '../screens/activity/ActivityDetailsScreen';
import { ActivityScreen } from '../screens/activity/ActivityScreen';
import { useAppStore } from '../state/app-store';
import { activityKeys } from '../state/activity-keys';
import { OwnerActivityDetailResponse } from '../types/activity';
import { detailActionCount, detailActionResult, detailDate, detailDuration, detailFailure, detailSource } from '../utils/activity-details';

jest.mock('../api/client', () => ({ apiClient: { get: jest.fn() } }));
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
}));
type Props = React.ComponentProps<typeof ActivityDetailsScreen>;
const mockGet = apiClient.get as jest.Mock;
const properties = [{ id: 1, name: 'Test property', status: 'ACTIVE' }, { id: 2, name: 'Other property', status: 'ACTIVE' }];
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const at = '2026-09-12T12:00:00Z';
const fixture = (patch: Partial<OwnerActivityDetailResponse> = {}): OwnerActivityDetailResponse => ({
  activityKey: 'opaque/key:12', propertyId: 1, propertyName: 'Test property', category: 'DEVICE', origin: 'MANUAL',
  outcome: 'COMPLETED', title: 'Reading lamp turned on', description: 'Turned on', deviceName: 'Reading lamp',
  roomName: 'Library', actorLabel: 'You', occurredAt: at, startedAt: at, completedAt: '2026-09-12T12:00:02.400Z', durationMs: 2400,
  relatedResourceType: 'DEVICE', relatedResourceId: 9, ...patch,
});

describe('M7-R5 canonical Activity Details', () => {
  let client: QueryClient;
  let detail: OwnerActivityDetailResponse;
  beforeEach(() => {
    jest.clearAllMocks();
    useAppStore.setState({ selectedPropertyId: 1 });
    detail = fixture();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    mockGet.mockImplementation(async (url: string) => url === '/api/owner/properties' ? properties : detail);
  });
  afterEach(() => client.clear());
  const wrap = (children: React.ReactNode) => <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={client}>{children}</QueryClientProvider></SafeAreaProvider>;
  const open = () => render(wrap(<ActivityDetailsScreen route={{ key: 'details', name: 'ActivityDetails', params: { propertyId: 1, activityKey: 'opaque/key:12' } }} navigation={{ navigate: mockNavigate, goBack: mockGoBack } as unknown as Props['navigation']} />));

  it('ACT-M5-01/02/03/04/05/06 fetches canonical Device detail using opaque route locators and shows human fields', async () => {
    const screen = await open();
    await screen.findByText('Reading lamp');
    expect(screen.getByText('Library')).toBeTruthy();
    expect(screen.getByText('Manual')).toBeTruthy();
    expect(screen.getByText('Turned on')).toBeTruthy();
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0);
    expect(screen.getByText('2.4 sec')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/api/owner/properties/1/activity/opaque%2Fkey%3A12');
    expect(mockGet.mock.calls.every(([url]) => url === '/api/owner/properties' || url.includes('/activity/'))).toBe(true);
  });

  it.each(['SCENE', 'AUTOMATION', 'SCHEDULE'] as const)('ACT-M5-07–25 %s uses real source, actor, timing, child actions and authoritative counts', async (category) => {
    detail = fixture({ category, origin: category === 'SCENE' ? 'MANUAL' : category, title: `${category} execution`, sceneName: 'Evening lights',
      automationName: category === 'AUTOMATION' ? 'Arrival lighting' : null, scheduleName: category === 'SCHEDULE' ? 'Sunset lights' : null,
      triggerSummary: 'Triggered by a device reading', plannedAt: at, actionCount: 4, completedActionCount: 3, outcome: 'PARTIAL',
      actions: [{ deviceName: 'Bedroom light', roomName: 'Bedroom', actionLabel: 'Turned off', outcome: 'COMPLETED', resultLabel: 'Completed' },
        { deviceName: 'Hallway light', actionLabel: 'Turned on', outcome: 'FAILED', resultLabel: 'Timed out', safeFailureMessage: 'Command timed out.' }],
    });
    const screen = await open();
    await screen.findByText('Evening lights');
    expect(screen.getByText('Bedroom light')).toBeTruthy();
    expect(screen.getByText('Bedroom')).toBeTruthy();
    expect(screen.getByText('Turned off')).toBeTruthy();
    expect(screen.getByText('3 of 4 actions completed')).toBeTruthy();
    expect(screen.getAllByText('Partially completed').length).toBeGreaterThan(0);
    expect(screen.getByText('Timed out')).toBeTruthy();
    if (category === 'SCENE') expect(screen.getByText('You')).toBeTruthy();
    if (category === 'AUTOMATION') { expect(screen.getByText('Arrival lighting')).toBeTruthy(); expect(screen.getByText('Triggered by a device reading')).toBeTruthy(); }
    if (category === 'SCHEDULE') { expect(screen.getByText('Sunset lights')).toBeTruthy(); expect(screen.getByText('Planned')).toBeTruthy(); }
    expect(screen.queryByText('Rule')).toBeNull();
  });

  it.each(['RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'SKIPPED'] as const)('canonical %s outcome is explicit, never fabricated', async (outcome) => {
    detail = fixture({ outcome });
    const screen = await open();
    await screen.findByText('Reading lamp');
    const labels = { RUNNING: 'Running', COMPLETED: 'Completed', PARTIAL: 'Partially completed', FAILED: 'Failed', SKIPPED: 'Skipped' };
    expect(screen.getAllByText(labels[outcome]).length).toBeGreaterThan(0);
    if (outcome === 'SKIPPED') expect(screen.queryByText("Activity couldn't complete.")).toBeNull();
  });

  it('ACT-M5-26/27/28 allows canonical safe failures and replaces unknown diagnostics', async () => {
    detail = fixture({ outcome: 'FAILED', failureMessage: 'java.sql.Exception mqtt/private requestId=secret', category: 'SCENE', actions: [
      { deviceName: 'Light', actionLabel: 'Turned on', outcome: 'FAILED', safeFailureMessage: 'Device unavailable.' },
    ] });
    const screen = await open();
    await screen.findByText("Activity couldn't complete.");
    expect(screen.getByText('Device unavailable.')).toBeTruthy();
    expect(screen.queryByText(/java\.sql|mqtt\/private|requestId=secret/)).toBeNull();
  });

  it('ACT-M5-29/30/31 reconciles Running to final with the same mounted key and existing property invalidation', async () => {
    detail = fixture({ outcome: 'RUNNING', completedAt: null, durationMs: null });
    const screen = await open();
    await screen.findAllByText('Running');
    detail = fixture();
    await act(async () => { await client.invalidateQueries({ queryKey: activityKeys.property(1) }); });
    await screen.findByText('2.4 sec');
    expect(screen.queryByText('Running')).toBeNull();
    expect(screen.getAllByTestId('activity-detail-content')).toHaveLength(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(client.getQueryData(activityKeys.detail(1, 'opaque/key:12'))).toEqual(detail);
  });

  it('ACT-M5-32 other-property reconciliation never replaces the current detail', async () => {
    const screen = await open(); await screen.findByText('Reading lamp'); mockGet.mockClear();
    await act(async () => { await client.invalidateQueries({ queryKey: activityKeys.property(2) }); });
    expect(mockGet).not.toHaveBeenCalled(); expect(screen.getByText('Reading lamp')).toBeTruthy();
  });

  it('ACT-M5-34/36 Directory navigation passes locators only and keeps its selected filter', async () => {
    mockGet.mockImplementation(async (url: string) => url === '/api/owner/properties' ? properties : {
      items: [{ ...fixture(), summary: 'Turned on', contextLabel: 'Library' }], hasMore: false,
    });
    const screen = await render(wrap(<ActivityScreen />));
    await screen.findByText('Reading lamp turned on');
    await fireEvent.press(screen.getByLabelText('Devices activity'));
    await screen.findByText('Reading lamp turned on');
    await fireEvent.press(screen.getByTestId('activity-card-opaque/key:12'));
    expect(mockNavigate).toHaveBeenCalledWith('ActivityDetails', { propertyId: 1, activityKey: 'opaque/key:12' });
    expect(screen.getByLabelText('Devices activity').props.accessibilityState.selected).toBe(true);
  });

  it('ACT-M5-35 Back uses the existing navigation stack', async () => {
    const screen = await open(); await screen.findByText('Reading lamp');
    await fireEvent.press(screen.getByLabelText('Go back')); expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('ACT-M5-38 changing selected property immediately hides old detail and exits', async () => {
    const screen = await open(); await screen.findByText('Reading lamp');
    await act(() => useAppStore.setState({ selectedPropertyId: 2 }));
    expect(screen.queryByText('Reading lamp')).toBeNull(); expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls.some(([url]) => url.includes('/properties/2/activity/'))).toBe(false);
  });

  it.each([{ propertyId: 2 }, { activityKey: 'different opaque key' }])('ACT-M5-39 mismatched canonical detail %j is never rendered', async (patch) => {
    detail = fixture({ ...patch, title: 'Foreign private title' });
    const screen = await open(); await screen.findByText('This activity is no longer available.');
    expect(screen.queryByText('Foreign private title')).toBeNull(); expect(screen.queryByText('View Device')).toBeNull();
  });

  it('ACT-M5-40 displays a shaped skeleton without invented data', async () => {
    mockGet.mockReturnValue(new Promise(() => undefined));
    const screen = await open(); expect(screen.getByTestId('activity-detail-skeleton')).toBeTruthy();
    expect(screen.queryByText('Completed')).toBeNull();
  });

  it('ACT-M5-41/42 a safe error can deliberately retry', async () => {
    let fail = true;
    mockGet.mockImplementation(async (url: string) => { if (url === '/api/owner/properties') return properties; if (fail) throw new Error('internal secret'); return detail; });
    const screen = await open(); await screen.findByText("Activity details couldn't be loaded.");
    expect(screen.queryByText('internal secret')).toBeNull(); fail = false;
    await fireEvent.press(screen.getByText('Try Again')); expect(await screen.findByText('Reading lamp')).toBeTruthy();
  });

  it.each([403, 404])('ACT-M5-43 status %s has a non-leaking unavailable state', async (statusCode) => {
    mockGet.mockImplementation(async (url: string) => { if (url === '/api/owner/properties') return properties; throw Object.assign(new Error('foreign identifier'), { statusCode }); });
    const screen = await open(); await screen.findByText('This activity is no longer available.');
    expect(screen.queryByText('foreign identifier')).toBeNull();
  });

  it.each([
    ['DEVICE', 'DeviceDetails', { deviceId: 9 }], ['SCENE', 'SceneDetails', { sceneId: 9, propertyId: 1 }],
    ['AUTOMATION', 'AutomationDetails', { automationId: 9, propertyId: 1 }], ['SCHEDULE', 'ScheduleDetails', { scheduleId: 9, propertyId: 1 }],
  ] as const)('safe %s source navigation reuses the existing route', async (category, destination, params) => {
    detail = fixture({ category, relatedResourceType: category });
    const screen = await open(); await screen.findByTestId('activity-detail-content');
    const label = `View ${category[0]}${category.slice(1).toLowerCase()}`;
    await fireEvent.press(screen.getByLabelText(label)); expect(mockNavigate).toHaveBeenCalledWith(destination, params);
  });

  it('omits absent timestamps, counts and child actions rather than fabricating evidence', async () => {
    detail = fixture({ category: 'SCENE', occurredAt: null, startedAt: null, completedAt: null, durationMs: null });
    const screen = await open(); await screen.findByTestId('activity-detail-content');
    expect(screen.queryByText('Occurred')).toBeNull(); expect(screen.queryByText('Started')).toBeNull();
    expect(screen.queryByText('Duration')).toBeNull(); expect(screen.queryByText('Actions')).toBeNull();
  });

  it('manual actor does not expose identity internals and optional navigation needs proven relationship', async () => {
    detail = fixture({ actorLabel: 'private@example.com', relatedResourceType: 'SCENE' });
    const screen = await open(); await screen.findByText('Household member');
    expect(screen.queryByText('private@example.com')).toBeNull(); expect(screen.queryByText('View Device')).toBeNull();
  });
});

describe('M7-R5 defensive presentation', () => {
  it('does not derive missing business timing or counts from child rows', () => {
    expect(detailDate('not a date')).toBeNull(); expect(detailDuration(null)).toBeNull(); expect(detailDuration(-1)).toBeNull();
    expect(detailDuration(62000)).toBe('1 min 2 sec'); expect(detailDuration(3600000)).toBe('1 hr');
    expect(detailActionCount(fixture({ actions: [{ outcome: 'COMPLETED' }] }))).toBeNull();
    expect(detailActionCount(fixture({ actionCount: 0, completedActionCount: 0 }))).toBe('0 of 0 actions completed');
  });
  it('humanizes supported child results and never exposes an unknown raw result', () => {
    expect(detailActionResult({ outcome: 'FAILED', resultLabel: 'TIMEOUT' })).toBe('Timed out');
    expect(detailActionResult({ outcome: 'FAILED', resultLabel: 'REJECTED' })).toBe('Rejected');
    expect(detailActionResult({ outcome: 'FAILED', resultLabel: 'SQL_PRIVATE_CODE' })).toBe('Failed');
    expect(detailFailure('Device unavailable.')).toBe('Device unavailable.');
    expect(detailFailure('secret diagnostic')).toBe("Activity couldn't complete."); expect(detailFailure(null)).toBeNull();
  });
  it('source relationships need an explicit matching property and safe positive ID', () => {
    expect(detailSource(fixture({ propertyId: 2 }), 1)).toBeNull();
    expect(detailSource(fixture({ relatedResourceId: -1 }), 1)).toBeNull();
    expect(detailSource(fixture({ relatedResourceType: 'MQTT' }), 1)).toBeNull();
    expect(detailSource(fixture(), 1)).toEqual({ type: 'DEVICE', id: 9 });
  });
});
