import React from 'react';
import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CasaFloatingToast } from '../design-system/components/CasaFloatingToast';

describe('M8-R5C QR feedback toast', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    // The toast owns its timer and clears it on unmount. Clearing any
    // animation timers here keeps Jest from flushing React Native's async
    // animation callbacks outside an act() scope.
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('dismisses after the short flagship duration', async () => {
    const onDismiss = jest.fn();
    const { getByTestId, unmount } = await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } }}>
        <CasaFloatingToast
          testID="security-toast"
          title="Code scanned"
          message="Review the sign-in request."
          variant="success"
          onDismiss={onDismiss}
        />
      </SafeAreaProvider>,
    );

    expect(getByTestId('security-toast')).toBeTruthy();
    jest.advanceTimersByTime(2400);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await unmount();
  });

  it('cleans up its timer when unmounted', async () => {
    const onDismiss = jest.fn();
    const { unmount } = await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } }}>
        <CasaFloatingToast title="Couldn’t scan code" message="Try again." onDismiss={onDismiss} />
      </SafeAreaProvider>,
    );
    await unmount();
    jest.advanceTimersByTime(2400);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('supports the one-second temporary sign-in feedback duration', async () => {
    const onDismiss = jest.fn();
    const { unmount } = await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } }}>
        <CasaFloatingToast
          testID="temporary-code-toast"
          title="Sign-in code generated"
          message="Enter the code on the Owner Platform."
          variant="success"
          durationMs={1000}
          onDismiss={onDismiss}
        />
      </SafeAreaProvider>,
    );

    // The one-second dwell is followed by the component's 180ms fade-out.
    jest.advanceTimersByTime(1300);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await unmount();
  });
});
