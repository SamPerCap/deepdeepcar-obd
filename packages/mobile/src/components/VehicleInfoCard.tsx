import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import type { ConnectionStatus } from '@/store/device_store';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

const WIREFRAME_IMAGE = require('../../assets/images/seat-ibiza-6f-wireframe.png');

export interface VehicleInfoCardProps {
  /** Vehicle make + model, e.g. 'Seat Ibiza 6F'. */
  vehicle: string;
  /** Línea secundaria (p. ej. «Año modelo 2017 (según VIN)»). */
  platform: string;
  /** Etiqueta del chip secundario. Por defecto «Plataforma». */
  platformLabel?: string;
  /** Silueta wireframe de fondo (solo si encaja con el coche detectado). Por defecto true. */
  showWireframe?: boolean;
  /** Live connection status from the device store. */
  connectionStatus: ConnectionStatus;
}

/** Etiquetas del badge de enlace del hero (portadas de topnav.js HERO_BADGE_LABELS). */
export const HERO_BADGE_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Color del badge por estado. */
export const HERO_BADGE_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,
  connecting: colors.warn,
  disconnected: colors.muted,
};

/** Chip de meta (label + valor) reutilizado en la fila de meta del hero. */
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
 * Hero del vehículo con paridad de composición web (SPEC 0031, porta
 * `.hero-widget`/`.hero-silhouette` de app.css:154-178): la silueta wireframe
 * es una capa de fondo absoluta a sangre completa (cover, opacity 0.65,
 * mirror+escala -1.6/1.6, pointerEvents none) pintada ANTES del badge, nombre
 * y meta-chips (orden de hijos = orden de pintado). Sustituye la caja de
 * imagen de 140px de SPEC 0025. Presentación pura.
 */
export function VehicleInfoCard({ vehicle, platform, platformLabel = 'Plataforma', showWireframe = true, connectionStatus }: VehicleInfoCardProps): React.JSX.Element {
  return (
    <View testID="vehicle-info-card" style={styles.card}>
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
    // En flujo (no absolute): con fuente grande el contenido crece y lo pisaba (auditoria UI #7).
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
