import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { RecordingReplay, REPLAY_TICK_MS } from './RecordingReplay';
import { formatDuration } from '@/lib/history_timeline';

const series = [{ pid: 0x0d, label: 'Velocidad', unit: 'km/h', points: [{ tMs: 0, value: 10 }, { tMs: 1000, value: 20 }] }];

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('RecordingReplay', () => {
  it('plays, advances the position and synced value, and stops at the end', () => {
    const durationMs = 2000;
    render(<RecordingReplay durationMs={durationMs} series={series} />);
    expect(screen.getByText('10 km/h')).toBeTruthy();
    fireEvent.press(screen.getByTestId('replay-toggle'));
    act(() => jest.advanceTimersByTime(REPLAY_TICK_MS * 4));
    expect(screen.getByTestId('replay-position').props.children.join('')).toBe(`${formatDuration(REPLAY_TICK_MS * 4)} / ${formatDuration(durationMs)}`);
    expect(screen.getByText('20 km/h')).toBeTruthy();
    act(() => jest.advanceTimersByTime(durationMs));
    expect(screen.getByText('Reproducir')).toBeTruthy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('10 s jumps clamped to [0, duration]; pause clears the interval', () => {
    render(<RecordingReplay durationMs={15000} series={series} />);
    fireEvent.press(screen.getByTestId('replay-forward'));
    fireEvent.press(screen.getByTestId('replay-forward'));
    expect(screen.getByTestId('replay-position').props.children.join('')).toBe(`${formatDuration(15000)} / ${formatDuration(15000)}`);
    fireEvent.press(screen.getByTestId('replay-back'));
    expect(screen.getByTestId('replay-position').props.children.join('')).toBe(`${formatDuration(5000)} / ${formatDuration(15000)}`);
    fireEvent.press(screen.getByTestId('replay-toggle'));
    expect(jest.getTimerCount()).toBe(1);
    fireEvent.press(screen.getByTestId('replay-toggle'));
    expect(jest.getTimerCount()).toBe(0);
  });

  it('unmounting while playing leaves no intervals (§12)', () => {
    const { unmount } = render(<RecordingReplay durationMs={5000} series={series} />);
    fireEvent.press(screen.getByTestId('replay-toggle'));
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('without series: says so', () => {
    render(<RecordingReplay durationMs={1000} series={[]} />);
    expect(screen.getByText(/no tiene lecturas de parámetros/)).toBeTruthy();
  });
});
