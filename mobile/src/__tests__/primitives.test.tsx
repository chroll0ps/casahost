import React from 'react';
import { Text } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  CasaButton,
  CasaStatusChip,
  CasaCard,
  CasaToggle,
  CasaMetricCard,
  CasaEmptyState,
  CasaErrorState,
  CasaToast,
  CasaScreen,
  CasaBottomNavigation,
} from '../design-system';

describe('CASAHOST V3 Primitives', () => {
  describe('CasaButton', () => {
    it('renders label correctly', async () => {
      const { getByText } = await render(
        <CasaButton label="Confirm Action" onPress={() => {}} />
      );
      expect(getByText('Confirm Action')).toBeTruthy();
    });

    it('triggers onPress when clicked', async () => {
      const onPressMock = jest.fn();
      const { getByText } = await render(
        <CasaButton label="Click Me" onPress={onPressMock} />
      );
      fireEvent.press(getByText('Click Me'));
      expect(onPressMock).toHaveBeenCalledTimes(1);
    });

    it('does not trigger onPress when disabled', async () => {
      const onPressMock = jest.fn();
      const { getByText } = await render(
        <CasaButton label="Disabled" disabled onPress={onPressMock} />
      );
      fireEvent.press(getByText('Disabled'));
      expect(onPressMock).not.toHaveBeenCalled();
    });

    it('shows loading indicator when loading', async () => {
      const { getByTestId } = await render(
        <CasaButton label="Submit" loading testID="test-button" onPress={() => {}} />
      );
      expect(getByTestId('test-button-spinner')).toBeTruthy();
    });
  });

  describe('CasaStatusChip', () => {
    it('renders status label correctly', async () => {
      const { getByText } = await render(
        <CasaStatusChip label="Online" variant="success" />
      );
      expect(getByText('Online')).toBeTruthy();
    });

    it('renders warning and danger variants', async () => {
      const { getByText: getWarning } = await render(
        <CasaStatusChip label="Expiring Soon" variant="warning" />
      );
      expect(getWarning('Expiring Soon')).toBeTruthy();

      const { getByText: getDanger } = await render(
        <CasaStatusChip label="Offline" variant="danger" />
      );
      expect(getDanger('Offline')).toBeTruthy();
    });
  });

  describe('CasaCard', () => {
    it('renders children with card container', async () => {
      const { getByText } = await render(
        <CasaCard testID="test-card">
          <Text>Card Content</Text>
        </CasaCard>
      );
      expect(getByText('Card Content')).toBeTruthy();
    });

    it('fires onPress if provided', async () => {
      const onPress = jest.fn();
      const { getByTestId } = await render(
        <CasaCard onPress={onPress} testID="pressable-card">
          <Text>Tap Card</Text>
        </CasaCard>
      );
      fireEvent.press(getByTestId('pressable-card'));
      expect(onPress).toHaveBeenCalledTimes(1);
    });
  });

  describe('CasaToggle', () => {
    it('triggers onValueChange on press', async () => {
      const onValueChange = jest.fn();
      const { getByTestId } = await render(
        <CasaToggle value={false} onValueChange={onValueChange} testID="test-toggle" />
      );
      fireEvent.press(getByTestId('test-toggle'));
      expect(onValueChange).toHaveBeenCalledWith(true);
    });
  });

  describe('CasaMetricCard', () => {
    it('renders metric label, value and unit', async () => {
      const { getByText } = await render(
        <CasaMetricCard label="Temperature" value="23.5" unit="°C" />
      );
      expect(getByText('Temperature')).toBeTruthy();
      expect(getByText('23.5')).toBeTruthy();
      expect(getByText('°C')).toBeTruthy();
    });
  });

  describe('CasaEmptyState', () => {
    it('renders title and description', async () => {
      const { getByText } = await render(
        <CasaEmptyState title="No Devices Found" description="Connect devices to view them." />
      );
      expect(getByText('No Devices Found')).toBeTruthy();
      expect(getByText('Connect devices to view them.')).toBeTruthy();
    });
  });

  describe('CasaErrorState', () => {
    it('renders normalized error and retry button', async () => {
      const onRetry = jest.fn();
      const { getByText } = await render(
        <CasaErrorState message="Network connection lost" onRetry={onRetry} />
      );
      expect(getByText('Network connection lost')).toBeTruthy();
      fireEvent.press(getByText('Try Again'));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  });

  describe('CasaToast', () => {
    it('renders toast message and title', async () => {
      const { getByText } = await render(
        <CasaToast title="Success" message="Settings updated" variant="success" />
      );
      expect(getByText('Success')).toBeTruthy();
      expect(getByText('Settings updated')).toBeTruthy();
    });
  });

  describe('CasaScreen Floating Navigation Clearance', () => {
    const testMetrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 47, left: 0, right: 0, bottom: 34 },
    };

    it('renders content with floating navigation visible clearance', async () => {
      const { getByText } = await render(
        <SafeAreaProvider initialMetrics={testMetrics}>
          <CasaScreen floatingNavigation="visible">
            <Text>Screen With Floating Nav</Text>
          </CasaScreen>
        </SafeAreaProvider>
      );
      expect(getByText('Screen With Floating Nav')).toBeTruthy();
    });

    it('renders content with floating navigation hidden (detail screen mode)', async () => {
      const { getByText } = await render(
        <SafeAreaProvider initialMetrics={testMetrics}>
          <CasaScreen floatingNavigation="hidden">
            <Text>Detail Screen Without Floating Nav</Text>
          </CasaScreen>
        </SafeAreaProvider>
      );
      expect(getByText('Detail Screen Without Floating Nav')).toBeTruthy();
    });
  });

  describe('CasaBottomNavigation', () => {
    const testMetrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 47, left: 0, right: 0, bottom: 34 },
    };

    it('renders all 4 canonical navigation items and handles selection', async () => {
      const onSelect = jest.fn();
      const { getByText } = await render(
        <SafeAreaProvider initialMetrics={testMetrics}>
          <CasaBottomNavigation activeKey="Home" onSelect={onSelect} showLabels />
        </SafeAreaProvider>
      );

      expect(getByText('Home')).toBeTruthy();
      expect(getByText('Rooms')).toBeTruthy();
      expect(getByText('Automations')).toBeTruthy();
      expect(getByText('Profile')).toBeTruthy();

      fireEvent.press(getByText('Rooms'));
      expect(onSelect).toHaveBeenCalledWith('Rooms');
    });
  });
});

