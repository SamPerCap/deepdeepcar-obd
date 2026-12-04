import { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { discoveryRepository } from '@/services/discovery_repository';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { enqueueTransportOp } from '@/services/sensor_reader';
import { TesterPresentEcuProbe } from '@/infrastructure/ecu_presence_probe';
import { engineCatalogDids } from '@/infrastructure/sensor_catalog_loader';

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
 * The engine also probes the catalog DIDs outside the sweep range (SPEC 0059).
 * Each request is its own mutex operation (the scanner passes the ECU address to send()).
 */
export async function runDiscovery(
  session: VgateStack,
  onProgress: (p: DidScanProgress) => void
): Promise<DiscoveryReport> {
  const queued = withQueuedTransport(session.connector, 'send');
  const didScanner = new UdsDidScanner(queued);
  const service = new CodeDiscoveryService(new ObdPidScanner(queued), didScanner, discoveryRepository, engineCatalogDids());
  const [engine] = await service.discoverAll({
    vehicleId: LOCAL_VEHICLE_ID,
    onProgress,
    presence: new TesterPresentEcuProbe(queued),
    scannerFor: () => didScanner
  });
  return engine;
}
