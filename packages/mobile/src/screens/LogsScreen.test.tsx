/**
 * SPEC 0029 (contract §6.1) — LogsScreen.tsx: loads the last 200 logs on
 * mount via getRecentLogs (mocked — its own persistence is covered by
 * log_repository.test.ts), filters them purely via log_view's filterLogs
 * (covered by log_view.test.ts), and shares the visible ones via the core
 * `Share` API (CA7). `device_store` reset in beforeEach, same pattern as
 * SettingsScreen.test.tsx/HomeScreen.test.tsx.
 */
const mockGetRecentLogs = jest.fn();
const mockPurgeOld = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/log_repository', () => ({
  getRecentLogs: (...args: unknown[]) => mockGetRecentLogs(...args),
  purgeOld: (...args: unknown[]) => mockPurgeOld(...args)
}));

const mockExportBundle = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/diagnostics_export', () => ({
  exportDiagnosticsBundle: (...args: unknown[]) => mockExportBundle(...args)
}));

import React from 'react';
import { Share } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { LogsScreen } from './LogsScreen';
import { useDeviceStore } from '@/store/device_store';

const TWO_LOGS = [
  { id: 2, level: 'error' as const, tag: 'ble_scanner', message: 'connect failed', timestamp: 200 },
  { id: 1, level: 'info' as const, tag: 'connection_session', message: 'session established', timestamp: 100 }
];

describe('LogsScreen (SPEC 0029)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRecentLogs.mockResolvedValue([]);
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    useDeviceStore.setState({ connectionStatus: 'disconnected' });
  });

  it('loads the recent logs on mount and renders a row per entry, most-recent first', async () => {
    mockGetRecentLogs.mockResolvedValue(TWO_LOGS);

    render(<LogsScreen />);

    await waitFor(() => expect(screen.getByTestId('logs-row-2')).toBeTruthy());
    expect(screen.getByTestId('logs-row-1')).toBeTruthy();

    const rows = screen.getAllByTestId(/^logs-row-\d+$/);
    expect(rows[0].props.testID).toBe('logs-row-2');
    expect(rows[1].props.testID).toBe('logs-row-1');
  });

  describe('CA5: filter by level', () => {
    it('shows only matching-level rows when a filter chip is pressed, and both again on "Todos"', async () => {
      mockGetRecentLogs.mockResolvedValue(TWO_LOGS);
      render(<LogsScreen />);
      await waitFor(() => expect(screen.getByTestId('logs-row-2')).toBeTruthy());

      fireEvent.press(screen.getByTestId('logs-filter-error'));

      expect(screen.getByTestId('logs-row-2')).toBeTruthy();
      expect(screen.queryByTestId('logs-row-1')).toBeNull();

      fireEvent.press(screen.getByTestId('logs-filter-ALL'));

      expect(screen.getByTestId('logs-row-2')).toBeTruthy();
      expect(screen.getByTestId('logs-row-1')).toBeTruthy();
    });
  });

  describe('CA7: share', () => {
    it('shares the visible logs as formatted text when the share button is pressed', async () => {
      mockGetRecentLogs.mockResolvedValue(TWO_LOGS);
      render(<LogsScreen />);
      await waitFor(() => expect(screen.getByTestId('logs-row-2')).toBeTruthy());

      fireEvent.press(screen.getByTestId('logs-share-button'));

      expect(Share.share).toHaveBeenCalledTimes(1);
      expect(Share.share).toHaveBeenCalledWith({ message: expect.stringContaining('connect failed') });
      const call = (Share.share as jest.Mock).mock.calls[0][0] as { message: string };
      expect(call.message).toContain('session established');
    });
  });

  describe('empty state', () => {
    it('shows the empty message and disables the share button when there are no logs', async () => {
      mockGetRecentLogs.mockResolvedValue([]);

      render(<LogsScreen />);

      await waitFor(() => expect(mockGetRecentLogs).toHaveBeenCalled());
      expect(screen.getByTestId('logs-empty')).toBeTruthy();
      expect(screen.getByTestId('logs-share-button').props.accessibilityState?.disabled).toBe(true);
    });
  });

  it('does not mount its own header (a single shell, Audit P1-11)', async () => {
    render(<LogsScreen />);
    await waitFor(() => expect(mockGetRecentLogs).toHaveBeenCalled());
    expect(screen.queryByTestId('app-header')).toBeNull();
  });

  it('exports only new data by default and everything on "Exportar todo"', () => {
    render(<LogsScreen />);

    fireEvent.press(screen.getByTestId('logs-export-bundle-button'));
    fireEvent.press(screen.getByTestId('logs-export-all-button'));

    expect(mockExportBundle.mock.calls).toEqual([['new'], ['all']]);
  });
});
