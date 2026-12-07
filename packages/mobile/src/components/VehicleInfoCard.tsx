import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import type { ConnectionStatus } from '@/store/device_store';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

const WIREFRAME_IMAGE = require('../../assets/images/seat-ibiza-6f-wireframe.png');

export interface VehicleInfoCardProps {
  /** Vehicle make + model, e.g. 'Seat Ibiza 6F'. */
  vehicle: string;
  /** Secondary line (e.g. «Año modelo 2017 (según VIN)»). */
  platform: string;
  /** Secondary chip label. Defaults to «Plataforma». */
  platformLabel?: string;
  /** Background wireframe silhouette (only if it matches the detected car). Defaults to true. */
  showWireframe?: boolean;
  /** Live connection status from the device store. */
  connectionStatus: ConnectionStatus;
  /** SPEC 0075: shorter card (Coche → Resumen keeps its first viewport). */
  compact?: boolean;
}

/** Hero link badge labels (ported from topnav.js HERO_BADGE_LABELS). */
export const HERO_BADGE_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Badge color per state. */
export const HERO_BADGE_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,
  connecting: colors.warn,
  disconnected: colors.muted,
};

/** Meta chip (label + value) reused in the hero meta row. */
function MetaChip({ label, value, valueTestID }: { label: string; value: string; valueTestID?: string }): React.JSX.Element {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipLabel}>{label}</Text>
      <Text testID={valueTestID} style={styles.chipValue}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Vehicle hero with web composition parity (SPEC 0031, ports
 * `.hero-widget`/`.hero-silhouette` from app.css:154-178): the wireframe silhouette
 * is a full-bleed absolute background layer (cover, opacity 0.65,
 * mirror+scale -1.6/1.6, pointerEvents none) painted BEFORE the badge, name
 * and meta chips (children order = paint order). Replaces the 140px image
 * box from SPEC 0025. Pure presentation.
 */
export function VehicleInfoCard({ vehicle, platform, platformLabel = 'Plataforma', showWireframe = true, connectionStatus, compact = false }: VehicleInfoCardProps): React.JSX.Element {
  return (
    <View testID="vehicle-info-card" style={[styles.card, compact && styles.compact]}>
      {showWireframe ? (
      <View testID="vehicle-wireframe-container" style={styles.wireframeContainer} pointerEvents="none">
        <Image
          testID="vehicle-wireframe-image"
          source={WIREFRAME_IMAGE}
          style={styles.wireframeImage}
          resizeMode="cover"
        />
      </View>
      ) : null}
      <View testID="vehicle-link-badge" style={styles.badge}>
        <View
          testID="vehicle-link-badge-dot"
          style={[styles.badgeDot, { backgroundColor: HERO_BADGE_COLORS[connectionStatus] }]}
        />
        <Text testID="vehicle-link-badge-label" style={[styles.badgeLabel, { color: HERO_BADGE_COLORS[connectionStatus] }]}>
          {HERO_BADGE_LABELS[connectionStatus]}
        </Text>
      </View>
      <Text style={styles.eyebrow}>VEHÍCULO</Text>
      <Text testID="vehicle-name" style={styles.vehicle}>
        {vehicle}
      </Text>
      <View style={styles.metaRow}>
        <MetaChip label={platformLabel} value={platform} valueTestID="vehicle-platform" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  compact: { minHeight: 140, padding: spacing.lg },
  card: {
    position: 'relative',
    width: '100%',
    minHeight: 260,
    justifyContent: 'flex-end',
    padding: spacing.xl,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  badge: {
    // In flow (not absolute): with a large font the content grows and used to overlap it (UI audit #7).
    alignSelf: 'flex-start',
    marginBottom: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface2,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
  },
  badgeLabel: {
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  wireframeContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  wireframeImage: {
    width: '100%',
    height: '100%',
    opacity: 0.65,
    transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }],
  },
  eyebrow: {
    fontFamily: fonts.mono,
    color: colors.accent,
    fontSize: typography.caption,
    letterSpacing: 1.5,
  },
  vehicle: {
    fontFamily: fonts.displayBold,
    color: colors.fg,
    fontSize: typography.valueCompact,
    marginTop: spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  chip: {
    backgroundColor: colors.surface2,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chipLabel: {
    color: colors.muted,
    fontSize: typography.caption,
  },
  chipValue: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
    marginTop: 2,
  },
});
