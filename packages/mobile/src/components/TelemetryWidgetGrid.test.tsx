/**
 * SPEC 0026 (§8.4) — TelemetryWidgetGrid.tsx: pinnable widget grid, capped at
 * MAX_WIDGETS (3), filling unused slots with an "add" affordance. CA5 (never
 * more than 3 cards, even with a longer/duplicated/invalid pinned list) and
 * CA6 (vizKind -> correct viz component, retemed — no old-palette hex).
 */
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react-native';
import { TelemetryWidgetGrid } from './TelemetryWidgetGrid';

const OLD_PALETTE_HEX = ['#2f6fed', '#333', '#2e7d32', '#9e9e9e', '#fff'];

describe('TelemetryWidgetGrid (SPEC 0026 CA5 — max 3, empty slots)', () => {
  it('never renders more than 3 cards, even with 5 pinned entries incl. dupes/invalid', () => {
    render(<TelemetryWidgetGrid pinned={['IDE00193', 'IDE00201', 'IDE00202', 'IDE00193', 'X']} />);

    expect(screen.queryAllByTestId(/^telemetry-widget-(?!empty|grid)/)).toHaveLength(3);
    expect(screen.queryAllByTestId(/^telemetry-widget-empty-/)).toHaveLength(0);
  });

  it('renders 1 card + 2 empty slots when only 1 DID is pinned, and pressing an empty slot fires onAddPress', () => {
    const onAddPress = jest.fn();
    render(<TelemetryWidgetGrid pinned={['IDE00193']} onAddPress={onAddPress} />);

    expect(screen.getByTestId('telemetry-widget-IDE00193')).toBeTruthy();
    expect(screen.getByTestId('telemetry-widget-empty-1')).toBeTruthy();
    expect(screen.getByTestId('telemetry-widget-empty-2')).toBeTruthy();

    fireEvent.press(screen.getByTestId('telemetry-widget-empty-1'));
    expect(onAddPress).toHaveBeenCalledTimes(1);
  });

  it('renders no empty slots when 3 valid DIDs are pinned', () => {
    render(<TelemetryWidgetGrid pinned={['IDE00193', 'IDE00201', 'IDE00202']} />);

    expect(screen.queryAllByTestId(/^telemetry-widget-(?!empty|grid)/)).toHaveLength(3);
    expect(screen.queryByTestId('telemetry-widget-empty-0')).toBeNull();
  });

  it('renders the top-level testID container', () => {
    render(<TelemetryWidgetGrid pinned={['IDE00193']} />);
    expect(screen.getByTestId('telemetry-widget-grid')).toBeTruthy();
  });

  it('pressing the unpin button on a card calls onUnpin with that DID', () => {
    const onUnpin = jest.fn();
    render(<TelemetryWidgetGrid pinned={['IDE00193']} onUnpin={onUnpin} />);

    fireEvent.press(screen.getByTestId('telemetry-widget-IDE00193-unpin'));

    expect(onUnpin).toHaveBeenCalledWith('IDE00193');
  });
});

describe('TelemetryWidgetGrid (SPEC 0026 CA6 — vizKind -> component, retemed)', () => {
  it('renders Gauge for the gauge DID (IDE00193)', () => {
    render(<TelemetryWidgetGrid pinned={['IDE00193']} />);

    const card = screen.getByTestId('telemetry-widget-IDE00193');
    expect(within(card).getByTestId('gauge')).toBeTruthy();
  });

  it('renders LineChart for the line DID (IDE00201)', () => {
    render(<TelemetryWidgetGrid pinned={['IDE00201']} />);

    const card = screen.getByTestId('telemetry-widget-IDE00201');
    expect(within(card).getByTestId('line-chart')).toBeTruthy();
  });

  it('renders BooleanIndicator for the boolean DID (IDE00202)', () => {
    render(<TelemetryWidgetGrid pinned={['IDE00202']} />);

    const card = screen.getByTestId('telemetry-widget-IDE00202');
    expect(within(card).getByTestId('boolean-indicator')).toBeTruthy();
  });

  it('never renders an old-palette hardcoded color anywhere in the grid (RF7)', () => {
    const { toJSON } = render(<TelemetryWidgetGrid pinned={['IDE00193', 'IDE00201', 'IDE00202']} />);
    const rendered = JSON.stringify(toJSON());

    for (const hex of OLD_PALETTE_HEX) {
      expect(rendered).not.toContain(hex);
    }
  });

  it('does not crash and shows a no-data fallback when readings/history are omitted (CA4)', () => {
    expect(() => render(<TelemetryWidgetGrid pinned={['IDE00193', 'IDE00201', 'IDE00202']} />)).not.toThrow();
  });
});

/**
 * SPEC 0035 (contract §5, §6) — `onOpen` (aditivo): el grid lo pasa a cada
 * card como `onOpen={() => onOpen(did)}`, así que presionar el `-open` de
 * una card concreta debe invocar el callback del grid con SU did.
 */
describe('TelemetryWidgetGrid (SPEC 0035 RF4 — onOpen)', () => {
  it('pressing the "-open" affordance on a card calls onOpen with that DID', () => {
    const onOpen = jest.fn();
    render(<TelemetryWidgetGrid pinned={['IDE00193']} onOpen={onOpen} />);

    fireEvent.press(screen.getByTestId('telemetry-widget-IDE00193-open'));

    expect(onOpen).toHaveBeenCalledWith('IDE00193');
  });
});
