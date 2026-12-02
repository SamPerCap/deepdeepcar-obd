/**
 * SPEC 0025 — VehicleInfoCard (hero) rewrite (REWRITES the SPEC 0008 suite
 * per contract §0.1/§4/§7). Later touched post-0025 to replace the SPEC 0009
 * 3D viewer (never rendered reliably on device) with a static wireframe
 * image (same asset as the web hero, SPEC 0023).
 *
 * The old "Estado: <status>" text is gone, replaced by a link badge
 * (`vehicle-link-badge-label`/`-dot`) bound to the real connectionStatus
 * prop. Vehicle/platform (CA3) survive unchanged.
 *
 * SPEC 0031 — hero wireframe parity: the wireframe silhouette becomes an
 * absolute full-bleed background layer (cover, opacity 0.65, mirror+scale
 * -1.6/1.6, pointerEvents none) painted before the badge/name/meta, and the
 * card gains the `.hero-widget` web composition (minHeight 260, overflow
 * hidden, justifyContent flex-end, badge pinned top-left).
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import '@testing-library/react-native/extend-expect';
import { VehicleInfoCard, HERO_BADGE_LABELS, HERO_BADGE_COLORS } from './VehicleInfoCard';
import type { ConnectionStatus } from '@/store/device_store';

/**
 * Hex colors owned by the pre-0025 scaffold VehicleInfoCard (card background
 * '#fff', border '#e0e4ea', vehicle-name text '#1a1a1a', platform/status text
 * '#666'). None of these appear anywhere in the new token palette (contract
 * §1/§2) or in the wireframe image container's styling.
 */
const OLD_SCAFFOLD_COLORS = ['#fff', '#e0e4ea', '#1a1a1a', '#666'];

const STATUSES: ConnectionStatus[] = ['connected', 'connecting', 'disconnected'];

describe('VehicleInfoCard (SPEC 0025 — CA1)', () => {
  it('does not render any hardcoded color from the old scaffold palette', () => {
    const { toJSON } = render(
      <VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />
    );
    const rendered = JSON.stringify(toJSON());

    for (const oldColor of OLD_SCAFFOLD_COLORS) {
      expect(rendered).not.toContain(oldColor);
    }
  });
});

describe('VehicleInfoCard (SPEC 0025 — CA3, survives the redesign)', () => {
  it('still shows the vehicle and platform as their own text nodes', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByText('Seat Ibiza 6F')).toBeTruthy();
    expect(screen.getByText('MQB A0')).toBeTruthy();
  });

  it('mounts the wireframe image in place of the old 3D viewer', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="connected" />);

    expect(screen.getByTestId('vehicle-wireframe-container')).toBeTruthy();
    expect(screen.getByTestId('vehicle-wireframe-image')).toBeTruthy();
  });
});

describe('VehicleInfoCard (SPEC 0025 — link badge replaces "Estado: <status>")', () => {
  it('no longer renders the old "Estado: <status>" text', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.queryByText('Estado: disconnected')).toBeNull();
  });

  it.each(STATUSES)('shows the exact badge label for connectionStatus="%s"', (status) => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus={status} />);

    expect(screen.getByTestId('vehicle-link-badge-label').props.children).toBe(HERO_BADGE_LABELS[status]);
  });

  it.each(STATUSES)('shows the exact badge dot color for connectionStatus="%s"', (status) => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus={status} />);

    expect(screen.getByTestId('vehicle-link-badge-dot')).toHaveStyle({
      backgroundColor: HERO_BADGE_COLORS[status]
    });
  });
});

describe('VehicleInfoCard (SPEC 0031 — hero wireframe parity)', () => {
  it('renders the wireframe container as an absolute full-bleed background layer', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByTestId('vehicle-wireframe-container')).toHaveStyle({
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    });
  });

  it('renders the wireframe image with resizeMode="cover"', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByTestId('vehicle-wireframe-image').props.resizeMode).toBe('cover');
  });

  it('renders the wireframe image at opacity 0.65', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByTestId('vehicle-wireframe-image')).toHaveStyle({ opacity: 0.65 });
  });

  it('mirrors and scales the wireframe image with the exact web transform', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByTestId('vehicle-wireframe-image')).toHaveStyle({
      transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }],
    });
  });

  it('makes the wireframe layer transparent to touches (pointerEvents="none")', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByTestId('vehicle-wireframe-container').props.pointerEvents).toBe('none');
  });

  it('no longer reserves a fixed 140px surface2 box for the wireframe', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    const flat = StyleSheet.flatten(screen.getByTestId('vehicle-wireframe-container').props.style);
    expect(flat.height).toBeUndefined();
    expect(flat.backgroundColor).toBeUndefined();
  });

  it('paints badge, name and meta after (above) the wireframe layer in child order', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    const card = screen.getByTestId('vehicle-info-card');
    const ids = card.children.map((c: { props: { testID?: string } } | string) =>
      typeof c === 'string' ? undefined : c.props.testID,
    );
    expect(ids[0]).toBe('vehicle-wireframe-container');
    expect(ids.indexOf('vehicle-link-badge')).toBeGreaterThan(0);
    expect(ids.indexOf('vehicle-name')).toBeGreaterThan(ids.indexOf('vehicle-link-badge'));
  });

  it('keeps the web hero composition on the card (min-height 260, clipped, content at the bottom)', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    expect(screen.getByTestId('vehicle-info-card')).toHaveStyle({
      minHeight: 260, overflow: 'hidden', justifyContent: 'flex-end',
    });
  });

  it('pins the link badge to the top-left, in flow so large fonts cannot overlap it (UI audit #7)', () => {
    render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);

    const badge = screen.getByTestId('vehicle-link-badge');
    expect(badge).toHaveStyle({ alignSelf: 'flex-start', marginBottom: 'auto' });
    expect(badge).not.toHaveStyle({ position: 'absolute' });
  });
});
