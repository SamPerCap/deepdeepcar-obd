/** SPEC 0088 — while driving the whole app is covered; co-pilot mode or stopping gives it back. */
jest.mock('@/components/DrivingPanel', () => {
  const { CopilotToggle } = jest.requireActual('@/components/CopilotToggle');
  return { DrivingPanel: () => <CopilotToggle testID="driving-copilot" /> };
});
const mockTripCard = jest.fn((_p: { compact?: boolean }) => null);
jest.mock('@/components/TripLogCard', () => ({ TripLogCard: (p: { compact?: boolean }) => mockTripCard(p) }));

import React, { useEffect } from 'react';
import { BackHandler, Keyboard, Text } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { DrivingLock } from './DrivingLock';
import { useCopilotStore } from '@/store/copilot_store';
import { useDrivingStore } from '@/store/driving_store';

const mounted = jest.fn();
const unmounted = jest.fn();
function App(): React.JSX.Element {
  useEffect(() => {
    mounted();
    return unmounted;
  }, []);
  return <Text testID="app">app</Text>;
}

const remove = jest.fn();
let addBack: jest.SpyInstance;
const renderLock = () => render(<DrivingLock><App /></DrivingLock>);
const drive = (driving: boolean) => act(() => useDrivingStore.setState({ driving }));

beforeEach(() => {
  jest.clearAllMocks();
  useDrivingStore.setState({ driving: false });
  useCopilotStore.setState({ enabled: false });
  addBack = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('DrivingLock', () => {
  it('stopped: the app, no lock, back untouched', () => {
    renderLock();
    expect(screen.queryByTestId('driving-lock')).toBeNull();
    expect(screen.getByTestId('driving-lock-content').props.importantForAccessibility).toBe('auto');
    expect(addBack).not.toHaveBeenCalled();
  });

  it('driving: covers the app without remounting it, dismisses the keyboard and consumes back', () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    renderLock();
    drive(true);
    expect(screen.getByTestId('driving-lock')).toBeTruthy();
    expect(screen.getByTestId('driving-lock-content', { includeHiddenElements: true }).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(dismiss).toHaveBeenCalled();
    expect(addBack.mock.calls[0][0]).toBe('hardwareBackPress');
    expect(addBack.mock.calls[0][1]()).toBe(true);
    expect(mockTripCard.mock.calls.at(-1)![0].compact).toBe(true);
    drive(false);
    expect(screen.queryByTestId('driving-lock')).toBeNull();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(mounted).toHaveBeenCalledTimes(1);
    expect(unmounted).not.toHaveBeenCalled();
  });

  it('the co-pilot toggle on the lock unlocks the app; turning it off locks again', () => {
    renderLock();
    drive(true);
    fireEvent.press(within(screen.getByTestId('driving-scroll')).getByTestId('driving-copilot'));
    expect(screen.queryByTestId('driving-lock')).toBeNull();
    act(() => useCopilotStore.getState().toggle());
    expect(screen.getByTestId('driving-lock')).toBeTruthy();
  });
});
