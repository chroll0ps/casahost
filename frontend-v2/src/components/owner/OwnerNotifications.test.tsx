import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notifyOwner, OwnerNotificationViewport } from './OwnerNotifications';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Owner notification surface', () => {
  it('uses one compact dark floating surface for routine success feedback', async () => {
    vi.useFakeTimers();
    render(<OwnerNotificationViewport />);

    act(() => {
      notifyOwner({ tone: 'success', title: 'Automation enabled', message: 'Your automation is ready.' });
    });
    await act(async () => {
      await Promise.resolve();
      vi.runOnlyPendingTimers();
    });

    const toast = screen.getByRole('status');
    expect(toast).toHaveTextContent('Automation enabled');
    expect(toast.className).toContain('bg-[#1D2026]');
    expect(toast.className).toContain('rounded-[16px]');
    const progress = toast.querySelector('.owner-toast-progress');
    expect(progress).toHaveStyle({ animationDuration: '1000ms' });
  });

  it('renders a safe Assistant-unavailable message for provider/dependency failures', async () => {
    vi.useFakeTimers();
    render(<OwnerNotificationViewport />);

    act(() => {
      window.dispatchEvent(new CustomEvent('casahost-api-error', {
        detail: { assistant: true, category: 'ASSISTANT_TEMPORARILY_UNAVAILABLE', status: 503, code: 'LLM_RATE_LIMITED' },
      }));
    });
    await act(async () => {
      await Promise.resolve();
      vi.runOnlyPendingTimers();
    });

    expect(screen.getByRole('alert')).toHaveTextContent('CasaHost is temporarily unavailable');
    expect(screen.getByRole('alert')).toHaveTextContent('Please try again shortly.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('LLM_RATE_LIMITED');
  });
});
