import { scheduleCoalescedMobileBackgroundWork } from '../performance/mobile-background';

describe('Mobile background scheduling', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('coalesces only replaceable work with the same key', () => {
    jest.useFakeTimers();
    const staleWork = jest.fn();
    const latestWork = jest.fn();
    const otherWork = jest.fn();
    const onCancel = jest.fn();

    scheduleCoalescedMobileBackgroundWork('activity:4', staleWork, 75, onCancel);
    scheduleCoalescedMobileBackgroundWork('activity:4', latestWork, 75);
    scheduleCoalescedMobileBackgroundWork('activity:5', otherWork, 75);
    expect(onCancel).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(75);

    expect(staleWork).not.toHaveBeenCalled();
    expect(latestWork).toHaveBeenCalledTimes(1);
    expect(otherWork).toHaveBeenCalledTimes(1);
  });
});
