import React from 'react';
import { act, render } from '@testing-library/react-native';
import { CasaTemperatureControl, temperatureFromArcPoint } from '../components/devices/CasaTemperatureControl';
import { CasaRangeControl, valueFromRangePosition } from '../components/devices/CasaRangeControl';
import {
  CommandFeedbackContextValue,
  CommandFeedbackProvider,
  useCommandFeedback,
} from '../components/feedback/CommandFeedbackContext';

describe('M4-R7 gesture controls and command feedback', () => {
  it('M4-R7-11/14 maps the AC arc to the approved 16–30°C integer contract', () => {
    expect(temperatureFromArcPoint(34, 130)).toBe(16);
    expect(temperatureFromArcPoint(226, 130)).toBe(30);
    expect(temperatureFromArcPoint(130, 34)).toBe(23);
    expect(temperatureFromArcPoint(-200, 800)).toBe(16);
    expect(temperatureFromArcPoint(999, 800)).toBe(30);
  });

  it('M4-R7-12/13 exposes a draft-only adjustable arc surface for release commits', async () => {
    const onChange = jest.fn();
    const utils = await render(
      <CasaTemperatureControl
        temperature={29}
        onChange={onChange}
        variant="hero"
        testID="ac-temperature"
      />
    );

    const arc = await utils.findByLabelText('Adjust temperature');
    expect(arc.props.accessibilityRole).toBe('adjustable');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('M4-R8-03 keeps the AC temperature readout above the arc hierarchy', async () => {
    const utils = await render(
      <CasaTemperatureControl
        temperature={29}
        onChange={() => {}}
        variant="hero"
      />
    );

    expect(await utils.findByText('29°C')).toBeTruthy();
    expect(await utils.findByLabelText('Adjust temperature')).toBeTruthy();
  });

  it('M4-R7-15/16 maps flagship line controls to stepped values', () => {
    expect(valueFromRangePosition(0, 280)).toBe(0);
    expect(valueFromRangePosition(140, 280)).toBe(50);
    expect(valueFromRangePosition(280, 280)).toBe(100);
    expect(valueFromRangePosition(175, 280, { min: 0, max: 100, step: 1, unit: '%' })).toBe(63);
  });

  it('M4-R7-15/16 exposes the flagship brightness line as an adjustable surface', async () => {
    const onChange = jest.fn();
    const utils = await render(
      <CasaRangeControl
        value={20}
        label="Brightness"
        onChange={onChange}
        variant="hero"
        testID="brightness-control"
      />
    );

    const track = await utils.findByLabelText('Adjust Brightness');
    expect(track.props.accessibilityRole).toBe('adjustable');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('M4-R7-17 never renders an unknown range value as zero', async () => {
    const utils = await render(<CasaRangeControl value={null} label="Position" onChange={() => {}} variant="hero" />);
    expect(await utils.findByText('—')).toBeTruthy();
    expect(utils.queryByText('0%')).toBeNull();
  });

  it('M4-R7-08/09 removes the dispatched island and keeps timeout feedback explicit', async () => {
    const feedbackRef: { current: CommandFeedbackContextValue | null } = { current: null };
    const Capture = () => {
      feedbackRef.current = useCommandFeedback();
      return null;
    };

    await render(
      <CommandFeedbackProvider>
        <Capture />
      </CommandFeedbackProvider>
    );

    await act(async () => {
      feedbackRef.current?.notifyCommandTimeout('SET_TEMPERATURE', 'Master AC');
    });
    expect(feedbackRef.current?.activeFeedback).toMatchObject({
      type: 'timeout',
      title: 'Update is taking longer than expected',
      subtitle: 'Device confirmation was not received yet',
    });
    expect(feedbackRef.current?.activeFeedback?.title).not.toBe('Command Dispatched');
  });
});
