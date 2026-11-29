import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import type { Schedule } from '@/types/schedule';
import { scheduleNeedsFutureTimeBeforeEnable } from './scheduleUtils';
import { ScheduleToggle } from './ScheduleToggle';

const toggleMock = vi.hoisted(() => ({ mutation: null as unknown }));
const notifyOwnerMock = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useSchedules', () => ({ useUpdateSchedule: () => toggleMock.mutation }));
vi.mock('@/components/owner/OwnerNotifications', () => ({ notifyOwner: notifyOwnerMock }));
vi.mock('@/components/ui/Switch', () => ({
  Switch: ({ checked, onCheckedChange, disabled, ...props }: { checked: boolean; onCheckedChange: (next: boolean) => void; disabled?: boolean }) => (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onCheckedChange(!checked)} {...props} />
  ),
}));

const baseSchedule: Schedule = {
  id: 'schedule-1', propertyId: '4', propertyName: 'Villa', sceneId: '11', sceneName: 'Evening', sceneActionCount: 2,
  name: 'Evening comfort', enabled: false, timezone: 'UTC', recurrenceType: 'DAILY', localTime: '20:00', startDate: '2026-09-01', daysOfWeek: [], version: 7,
};

function renderToggle(schedule = baseSchedule) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><ScheduleToggle schedule={schedule} /></QueryClientProvider>);
}

describe('ScheduleToggle', () => {
  beforeEach(() => {
    notifyOwnerMock.mockReset();
    toggleMock.mutation = { isPending: false, error: null, mutate: vi.fn() };
  });
  afterEach(() => cleanup());

  it('sends one current-version update and confirms a successful enable', () => {
    const mutate = vi.fn((_request: unknown, callbacks: { onSuccess: (schedule: Schedule) => void }) => callbacks.onSuccess({ ...baseSchedule, enabled: true, version: 8 }));
    toggleMock.mutation = { isPending: false, error: null, mutate };
    renderToggle();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable Evening comfort' }));

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).toMatchObject({ enabled: true, version: 7 });
    expect(notifyOwnerMock).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', title: 'Schedule enabled' }));
  });

  it('confirms a successful pause', () => {
    const active = { ...baseSchedule, enabled: true, nextRunAt: '2026-10-01T20:00:00Z' };
    const mutate = vi.fn((_request: unknown, callbacks: { onSuccess: (schedule: Schedule) => void }) => callbacks.onSuccess({ ...active, enabled: false, version: 8 }));
    toggleMock.mutation = { isPending: false, error: null, mutate };
    renderToggle(active);

    fireEvent.click(screen.getByRole('switch', { name: 'Pause Evening comfort' }));

    expect(notifyOwnerMock).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', title: 'Schedule paused' }));
  });

  it('blocks a passed one-time schedule and directs the owner to edit its time', () => {
    const passedOnce = { ...baseSchedule, recurrenceType: 'ONCE' as const, startDate: '2026-09-01', localTime: '08:00', nextRunAt: null };
    expect(scheduleNeedsFutureTimeBeforeEnable(passedOnce, new Date('2026-09-12T12:00:00Z'))).toBe(true);
    renderToggle(passedOnce);

    expect(screen.getByRole('switch', { name: 'Enable Evening comfort' })).toBeDisabled();
    expect(screen.getByText(/Edit its time before enabling it/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Edit schedule' })).toHaveAttribute('href', '/schedules/schedule-1/edit');
  });

  it('blocks a recurring schedule after its final occurrence today', () => {
    const endedToday = {
      ...baseSchedule,
      recurrenceType: 'DAILY' as const,
      startDate: '2026-09-01',
      localTime: '08:00',
      endDate: '2026-09-12',
      nextRunAt: null,
    };
    expect(scheduleNeedsFutureTimeBeforeEnable(endedToday, new Date('2026-09-12T12:00:00Z'))).toBe(true);
  });

  it('keeps recurring schedules resumable when another occurrence remains', () => {
    const futureOccurrence = {
      ...baseSchedule,
      recurrenceType: 'WEEKDAYS' as const,
      startDate: '2026-09-01',
      localTime: '08:00',
      endDate: '2026-09-14',
      nextRunAt: null,
    };
    expect(scheduleNeedsFutureTimeBeforeEnable(futureOccurrence, new Date('2026-09-12T12:00:00Z'))).toBe(false);
  });

  it('maps the server past-time validation to the same actionable message', () => {
    const error = new ApiError('One-time schedules must be in the future', 422, { code: 'SCHEDULE_ONCE_IN_PAST' });
    toggleMock.mutation = { isPending: false, error, mutate: vi.fn() };
    renderToggle();

    expect(screen.getByText(/Edit its time before enabling it/)).toBeTruthy();
    expect(screen.queryByText('Could not update this schedule. Please try again.')).toBeNull();
  });
});
