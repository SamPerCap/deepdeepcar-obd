import { holdBackgroundSweep } from '@/services/did_sweep_background';
import { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { discoveryRepository } from '@/services/discovery_repository';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { enqueueTransportOp } from '@/services/sensor_reader';
import { TesterPresentEcuProbe } from '@/infrastructure/ecu_presence_probe';
import { engineCatalogDids, unitCatalogDids } from '@/infrastructure/sensor_catalog_loader';
import { identifyUnit } from '@/application/services/unit_identification';
import { connectorIdentificationPorts } from '@/infrastructure/unit_identification_ports';
import { pruneUnitIdentifications, saveUnitIdentification } from '@/services/unit_identification_repository';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';

/** The app's single vehicle (single-vehicle app). Catalog persistence key. Lives in config/vehicle.ts (SPEC 0059). */
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
export { LOCAL_VEHICLE_ID };

/** Default target ECU of the single-vehicle app (same constant CodeDiscoveryService uses). */
export const DEFAULT_ECU_ADDRESS = '7E0';

/**
 * Wraps ONE transport method of `target` so it goes through the shared
 * mutex of sensor_reader (Review 0033): the scanners call the
 * transport directly and do not know the queue (DRY decision, contract
 * §0.6), so what is injected into them is serialised HERE — a discovery
 * launched from Settings cannot overlap `send()` with the screens
 * mounted underneath that poll via useLiveReadings/readSensor (single
 * `pendingChunk` slot of the pipe, contract §2). Proxy instead of a literal object:
 * the rest of the members delegate untouched and the observable shape of the
 * original connector/handler is preserved.
 */
export function withQueuedTransport<T extends object>(target: T, methodName: keyof T & string): T {
  return new Proxy(target, {
    get(t, prop) {
      const value = Reflect.get(t, prop) as unknown;
      if (typeof value !== 'function') {
        return value;
      }
      const method = (value as (...args: unknown[]) => unknown).bind(t);
      if (prop !== methodName) {
        return method;
      }
      return (...args: unknown[]) => enqueueTransportOp(() => Promise.resolve(method(...args)));
    }
  });
}

/**
 * Builds the discovery stack over the live session and runs discoverAll() (SPEC 0057:
 * engine + every other ECU that answers TesterPresent). Returns the engine report,
 * which is what Settings shows; the other ECUs' reports are persisted for the Explorer.
 * The engine also probes the catalog DIDs outside the sweep range (SPEC 0059); a present gateway unit
 * probes only its own catalog DIDs (SPEC 0062).
 * Each request is its own mutex operation (the scanner passes the ECU address to send()).
 * SPEC 0061: then every ECU found (engine and gateway units) gets its identification card.
 */
export async function runDiscovery(
  session: VgateStack,
  onProgress: (p: DidScanProgress) => void
): Promise<DiscoveryReport> {
  // SPEC 0071 RF3: discovery and the DID sweep both rewrite discovered_codes; the sweep waits.
  const release = await holdBackgroundSweep('discovery');
  try {
    return await discover(session, onProgress);
  } finally {
    release();
  }
}

async function discover(session: VgateStack, onProgress: (p: DidScanProgress) => void): Promise<DiscoveryReport> {
  const queued = withQueuedTransport(session.connector, 'send');
  const didScanner = new UdsDidScanner(queued);
  const service = new CodeDiscoveryService(new ObdPidScanner(queued), didScanner, discoveryRepository, engineCatalogDids(), unitCatalogDids());
  const reports = await service.discoverAll({
    vehicleId: LOCAL_VEHICLE_ID,
    onProgress,
    presence: new TesterPresentEcuProbe(queued),
    scannerFor: () => didScanner
  });
  await identifyFoundUnits(session, reports.map((r) => r.ecuAddress));
  return reports[0];
}

/**
 * SPEC 0061 RF5: identification card of each ECU found, persisted per (vehicle, unit), and the
 * cards of units not found this time are dropped. Every request is its own mutex op. A failed card
 * is logged and never fails the discovery; a link loss stops it (the supervisor reconnects).
 */
export async function identifyFoundUnits(session: VgateStack, ecus: readonly string[]): Promise<void> {
  const queuedSend = withQueuedTransport(session.connector, 'send');
  const queuedSendAll = withQueuedTransport(session.connector, 'sendAllEcu');
  const ports = connectorIdentificationPorts({
    send: (data, target) => queuedSend.send(data, target),
    sendAllEcu: (data, target) => queuedSendAll.sendAllEcu(data, target)
  });
  for (const ecu of ecus) {
    try {
      await saveUnitIdentification(LOCAL_VEHICLE_ID, await identifyUnit(ports, ecu));
    } catch (error) {
      if (error instanceof ConnectionError) throw error;
      logWarn('discovery', 'unit identification not saved', { ecu, ...errorMeta(error) });
    }
  }
  await pruneUnitIdentifications(LOCAL_VEHICLE_ID, ecus).catch((error: unknown) => {
    logWarn('discovery', 'stale unit identifications not pruned', errorMeta(error));
  });
}
