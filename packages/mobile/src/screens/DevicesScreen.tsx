import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, SectionList, Switch, StyleSheet, ActivityIndicator } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { EmptyState } from '@/components/ui/EmptyState';
import { ThemedDialog, type ThemedDialogVariant } from '@/components/ThemedDialog';
import { BLEScanner, DiscoveredDevice, isLocationServicesDisabledError } from '@/services/ble_scanner';
import { ensureBlePermissions, openLocationSettings } from '@/services/ble_permissions';
import { connectWithStages, disconnectCurrent } from '@/services/connection_flow';
import { getSavedDevices, saveDevice } from '@/services/device_repository';
import { pruneStaleDevices, rankScannedDevices, type RankedDevice } from '@/lib/obd_adapter_ranking';
import { useConnectionBusy, useDeviceStore, ScannedDevice } from '@/store/device_store';
import { humanizeError } from '@/lib/humanize_error';
import { connectOffline } from '@/services/offline_connect';
import { DEMO_ADDRESS } from '@/services/session_pipe_selector';
import { logError } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

/** Notice when the Bluetooth adapter is still off after offering to turn it on. */
const BLUETOOTH_OFF_MESSAGE = 'El Bluetooth sigue apagado. Actívalo en la tablet y vuelve a escanear.';
/** Safety net in case the permissions service provides no message of its own. */
const BLE_PERMISSION_FALLBACK_MESSAGE = 'Faltan permisos de Bluetooth para escanear.';
/** Notice when the system Location switch is off (Android requires it for BLE). */
const LOCATION_SERVICES_MESSAGE =
  'La Ubicación del sistema está apagada. Android la necesita para buscar dispositivos Bluetooth. Actívala y vuelve a escanear.';

/** A device not seen advertising within this time drops off the list while scanning. */
export const STALE_DEVICE_MS = 10000;
/** How often the list is checked for devices that stopped advertising. */
const PRUNE_INTERVAL_MS = 2000;
/** Minimum interval between two updates of the same device in the list. */
const DEVICE_UPDATE_THROTTLE_MS = 1000;

/**
 * RF1-RF7: scan button + discovered-device list + connection state.
 * Keeps the BLEScanner instance local to the screen (created once via
 * useState initializer) so DeviceList/scan lifecycle is scoped to this
 * screen, while connection status lives in the shared store (SRP).
 */
export function DevicesScreen(): React.JSX.Element {
  const [scanner] = useState(() => new BLEScanner());
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  /** True when the failure is system Location being off -> we show an action to Settings. */
  const [needsLocationSettings, setNeedsLocationSettings] = useState(false);
  /** Connection result pop-up (success/failure), themed to the app. */
  const [dialog, setDialog] = useState<{ variant: ThemedDialogVariant; title: string; message: string } | null>(null);

  /** Also show non-OBD and unnamed devices (hidden by default: the user did not know which one was theirs). */
  const [showAll, setShowAll] = useState(false);
  /** Address of the last adapter connected successfully (persisted in SQLite). */
  const [lastUsedAddress, setLastUsedAddress] = useState<string | null>(null);
  const isScanningRef = useRef(false);

  const devices = useDeviceStore((state) => state.devices);
  // Likely OBD adapters (and the last used) on top; the rest, by signal, only if requested.
  const ranked = useMemo(
    () => rankScannedDevices(devices, { showAll, lastUsedAddress }),
    [devices, showAll, lastUsedAddress]
  );
  const sections = useMemo(
    () =>
      [
        { key: 'adapters', title: 'Adaptadores OBD', data: ranked.adapters },
        { key: 'others', title: 'Otros dispositivos', data: ranked.others }
      ].filter((section) => section.data.length > 0),
    [ranked]
  );
  const selectedDevice = useDeviceStore((state) => state.selectedDevice);
  const connectionStatus = useDeviceStore((state) => state.connectionStatus);
  const busy = useConnectionBusy();
  const reconnecting = useDeviceStore((state) => state.reconnecting);
  /** Address of the live session, whoever opened it (this screen, Home or the automatic reconnection). */
  const connectedAddress = useDeviceStore((state) => state.activeSession?.address ?? null);
  const hasSession = useDeviceStore((state) => state.activeSession !== null);
  const addDevice = useDeviceStore((state) => state.addDevice);
  const selectDevice = useDeviceStore((state) => state.selectDevice);
  const setConnecting = useDeviceStore((state) => state.setConnecting);
  const setConnectionStatus = useDeviceStore((state) => state.setConnectionStatus);
  const setConnectedDeviceName = useDeviceStore((state) => state.setConnectedDeviceName);
  const setActiveSession = useDeviceStore((state) => state.setActiveSession);
  const clearDevices = useDeviceStore((state) => state.clearDevices);

  useEffect(() => {
    let cancelled = false;
    getSavedDevices()
      .then((saved) => {
        const address = saved[0]?.address;
        if (!cancelled && address) {
          setLastUsedAddress(address);
        }
      })
      .catch(() => {
        // best-effort: without persistence there is simply no "Último usado"
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // While scanning, drop those that stop advertising (moved away or switched off).
  useEffect(() => {
    isScanningRef.current = isScanning;
    if (!isScanning) {
      return undefined;
    }
    const timer = setInterval(() => {
      const state = useDeviceStore.getState();
      const keep = state.selectedDevice ? [state.selectedDevice.id] : [];
      const fresh = pruneStaleDevices(state.devices, Date.now(), STALE_DEVICE_MS, keep);
      state.retainDevices(fresh.map((device) => device.id));
    }, PRUNE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isScanning]);

  // Leaving the screen with a scan in progress stops it (do not leave the radio scanning for 30 s).
  useEffect(
    () => () => {
      if (isScanningRef.current) {
        scanner.stopScan();
      }
    },
    [scanner]
  );

  const handleScan = useCallback(async () => {
    setScanError(null);
    setNeedsLocationSettings(false);

    // Pre-scan gates: each missing prerequisite is RESOLVED
    // (asking for permission / offering to turn BT on / taking the user to location
    // settings), not reported as a raw SDK error with no way out.
    const permission = await ensureBlePermissions();
    if (!permission.granted) {
      setScanError(permission.message ?? BLE_PERMISSION_FALLBACK_MESSAGE);
      return;
    }

    // BT off -> launch the native enable dialog; if still off, warn.
    if (!(await scanner.isBluetoothOn())) {
      const enabled = await scanner.enableBluetooth();
      if (!enabled) {
        setScanError(BLUETOOTH_OFF_MESSAGE);
        return;
      }
    }

    // Each scan starts from scratch: the store is process memory and, without this,
    // devices from a previous scan (another place) stayed in the list.
    clearDevices();
    setIsScanning(true);

    // With repeated advertisements, each device arrives several times per second:
    // to the store at most once per second per device (RSSI + seen).
    const lastForwarded = new Map<string, number>();
    scanner.onDeviceFound((discovered: DiscoveredDevice) => {
      const now = Date.now();
      const previous = lastForwarded.get(discovered.id);
      if (previous !== undefined && now - previous < DEVICE_UPDATE_THROTTLE_MS) {
        return;
      }
      lastForwarded.set(discovered.id, now);
      const scanned: ScannedDevice = {
        id: discovered.id,
        address: discovered.id,
        name: discovered.name,
        rssi: discovered.rssi,
        serviceUUIDs: discovered.serviceUUIDs,
        lastSeenAt: now
      };
      addDevice(scanned);
    });

    scanner.onError((error: Error) => {
      // System Location being off is not a permission: no dialog can turn it
      // on, so we offer the button that opens its settings (see render).
      if (isLocationServicesDisabledError(error)) {
        setNeedsLocationSettings(true);
        setScanError(LOCATION_SERVICES_MESSAGE);
      } else {
        logError('DevicesScreen', 'scan failed', errorMeta(error));
        setScanError(humanizeError(error));
      }
    });

    // The scan runs in the background ~30s; isScanning stays set until it
    // ends (timeout) or the user cancels, not until scan() resolves.
    // TODO(pending): this UX improvement (search indicator + cancel) was
    // implemented quickly without tests or docs at the user's request (2026-07-23).
    // Missing: tests for onScanStopped/stopScan (ble_scanner) and for the indicator/cancel
    // button (DevicesScreen), and updating docs/index.html. Formalize in a SPEC.
    scanner.onScanStopped(() => setIsScanning(false));
    await scanner.scan();
  }, [scanner, addDevice, clearDevices]);

  const handleCancelScan = useCallback(() => {
    scanner.stopScan();
  }, [scanner]);

  const handleOpenLocationSettings = useCallback(async () => {
    await openLocationSettings();
  }, []);

  const handleSelect = useCallback(
    async (device: ScannedDevice) => {
      selectDevice(device);
      setConnecting(true);
      setConnectionStatus('connecting');

      const label = device.name ?? device.address;
      try {
        const session = await connectWithStages(device.address, useDeviceStore.getState().setConnectionProgress);
        setActiveSession(session);
        useDeviceStore.getState().setOfflineDemo(false);
        setConnectionStatus('connected');
        setConnectedDeviceName(label);
        setDialog({
          variant: 'success',
          title: 'Conexión correcta',
          message: `Conectado a ${label}. Abre «En vivo» para ver tus datos fijados o «Coche» para leer averías.`
        });
      } catch (error) {
        setActiveSession(null);
        setConnectionStatus('disconnected');
        logError('DevicesScreen', 'connect failed', errorMeta(error));
        const reason = humanizeError(error);
        setScanError(reason);
        setConnecting(false);
        setDialog({
          variant: 'error',
          title: 'No se pudo conectar',
          message: reason
        });
        return;
      }

      setConnecting(false);
      setLastUsedAddress(device.address);

      try {
        // Best-effort local persistence only — the UDS connection above already
        // succeeded and must not be reported as failed just because the SQLite
        // write hiccuped.
        await saveDevice({ address: device.address, name: device.name ?? device.address, type: 'BLE' });
      } catch {
        // swallow: connection state above is already correct either way
      }
    },
    [selectDevice, setConnecting, setConnectionStatus, setConnectedDeviceName, setActiveSession]
  );

  return (
    <View style={styles.container}>

      {isScanning ? (
        <>
          <View testID="scan-progress" style={styles.scanProgress}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.scanProgressText}>Buscando dispositivos…</Text>
          </View>
          <PressableScale testID="cancel-scan-button" style={styles.cancelButton} onPress={handleCancelScan}>
            <Text style={styles.cancelButtonText}>Cancelar búsqueda</Text>
          </PressableScale>
        </>
      ) : (
        <PressableScale testID="scan-button" style={styles.scanButton} onPress={handleScan}>
          <Text style={styles.scanButtonText}>Escanear dispositivos</Text>
        </PressableScale>
      )}

      {scanError && (
        <Text testID="scan-error" style={styles.error}>
          {scanError}
        </Text>
      )}
      {needsLocationSettings && (
        <PressableScale
          testID="open-location-settings"
          style={styles.locationButton}
          onPress={handleOpenLocationSettings}
        >
          <Text style={styles.locationButtonText}>Abrir ajustes de ubicación</Text>
        </PressableScale>
      )}

      {devices.length > 0 && (
        <View style={styles.showAllRow}>
          <Text style={styles.showAllLabel}>
            Mostrar todos los dispositivos
            {ranked.hiddenCount > 0 ? ` (${ranked.hiddenCount} ocultos)` : ''}
          </Text>
          <Switch
            testID="show-all-devices-toggle"
            accessibilityLabel="Mostrar todos los dispositivos"
            value={showAll}
            onValueChange={setShowAll}
          />
        </View>
      )}

      {hasSession || reconnecting ? (
        <PressableScale testID="disconnect-button" accessibilityRole="button" style={styles.cancelButton} onPress={() => void disconnectCurrent()}>
          <Text style={styles.cancelButtonText}>{hasSession ? 'Desconectar' : 'Dejar de reconectar'}</Text>
        </PressableScale>
      ) : null}

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.device.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text testID={`device-section-${section.key}`} style={styles.sectionHeader}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }: { item: RankedDevice<ScannedDevice> }) => {
          const device = item.device;
          const isConnected = connectedAddress === device.address;
          const isSelected = isConnected || (connectedAddress === null && selectedDevice?.id === device.id);
          const statusLabel = isSelected ? describeStatus(connectionStatus) : null;

          return (
            <PressableScale
              testID={`device-row-${device.id}`}
              style={[styles.deviceRow, isSelected && styles.deviceRowSelected]}
              onPress={() => handleSelect(device)}
              disabled={busy || isConnected}
            >
              <View style={styles.deviceNameRow}>
                <Text style={styles.deviceName}>{device.name ?? 'Dispositivo sin nombre'}</Text>
                {item.lastUsed && (
                  <Text testID={`device-badge-last-used-${device.id}`} style={styles.badge}>
                    Último usado
                  </Text>
                )}
                {item.likelyObd && (
                  <Text testID={`device-badge-obd-${device.id}`} style={styles.badge}>
                    OBD
                  </Text>
                )}
              </View>
              <Text style={styles.deviceAddress}>{device.address}</Text>
              <Text style={styles.deviceRssi}>{device.rssi} dBm</Text>
              {statusLabel && <Text style={styles.deviceStatus}>{statusLabel}</Text>}
            </PressableScale>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            compact
            icon="bluetooth-outline"
            title={
              devices.length > 0
                ? 'Ningún adaptador OBD a la vista. Si usas otro modelo, activa «Mostrar todos los dispositivos».'
                : 'Ningún dispositivo encontrado todavía.'
            }
          />
        }
      />

      <PressableScale
        testID="devices-try-demo"
        accessibilityRole="button"
        style={styles.cancelButton}
        disabled={busy || connectionStatus === 'connected'}
        onPress={() => {
          connectOffline(DEMO_ADDRESS, 'Demo (replay)')
            .then(() => setDialog({ variant: 'success', title: 'Modo demo', message: 'Conectado a un coche de demostración. Los datos no son de tu coche.' }))
            .catch((e: unknown) => {
              logError('DevicesScreen', 'demo connect failed', errorMeta(e));
              setScanError(humanizeError(e));
            });
        }}
      >
        <Text style={styles.cancelButtonText}>Probar sin adaptador (demo)</Text>
      </PressableScale>

      <ThemedDialog
        visible={dialog !== null}
        variant={dialog?.variant}
        title={dialog?.title ?? ''}
        message={dialog?.message ?? ''}
        onClose={() => setDialog(null)}
      />
    </View>
  );
}

function describeStatus(status: ReturnType<typeof useDeviceStore.getState>['connectionStatus']): string {
  switch (status) {
    case 'connected':
      return 'Conectado';
    case 'connecting':
      return 'Conectando…';
    default:
      return 'Desconectado';
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.lg,
    backgroundColor: colors.bg
  },
  title: {
    fontSize: typography.valueCompact,
    fontWeight: 'bold',
    marginBottom: spacing.lg,
    color: colors.fg
  },
  scanButton: {
    backgroundColor: colors.accentDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    alignItems: 'center'
  },
  scanButtonText: {
    color: colors.accent,
    fontWeight: '600'
  },
  scanProgress: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface2,
    borderRadius: radii.md
  },
  scanProgressText: {
    color: colors.fg,
    fontWeight: '600'
  },
  cancelButton: {
    marginTop: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    alignItems: 'center'
  },
  cancelButtonText: {
    color: colors.muted,
    fontWeight: '600'
  },
  error: {
    color: colors.danger,
    marginTop: spacing.md
  },
  locationButton: {
    marginTop: spacing.md,
    backgroundColor: colors.accentDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    alignItems: 'center'
  },
  locationButtonText: {
    color: colors.accent,
    fontWeight: '600'
  },
  deviceRow: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface2
  },
  deviceRowSelected: {
    backgroundColor: colors.accentDim
  },
  showAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    paddingHorizontal: spacing.sm
  },
  showAllLabel: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.muted
  },
  sectionHeader: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.muted,
    textTransform: 'uppercase',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.sm
  },
  deviceNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs
  },
  badge: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.accent,
    backgroundColor: colors.accentDim,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.xs,
    overflow: 'hidden'
  },
  deviceName: {
    fontSize: typography.body,
    fontWeight: '500',
    color: colors.fg
  },
  deviceAddress: {
    fontSize: typography.caption,
    fontFamily: fonts.mono,
    color: colors.muted
  },
  deviceRssi: {
    fontSize: typography.caption,
    color: colors.muted
  },
  deviceStatus: {
    fontSize: typography.caption,
    color: colors.accent,
    marginTop: 2
  }

});
