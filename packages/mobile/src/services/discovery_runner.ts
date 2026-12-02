import { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { discoveryRepository } from '@/services/discovery_repository';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { enqueueTransportOp } from '@/services/sensor_reader';

/** Vehículo único de la app (app mono-vehículo). Clave de persistencia del catálogo. */
export const LOCAL_VEHICLE_ID = 'seat-ibiza-6f';

/** ECU objetivo por defecto de la app mono-vehículo (misma constante que usa CodeDiscoveryService). */
export const DEFAULT_ECU_ADDRESS = '7E0';

/**
 * Envuelve UN método de transporte de `target` para que pase por el mutex
 * compartido de sensor_reader (Review 0033): los escáneres llaman al
 * transporte directamente y no conocen la cola (decisión DRY, contrato
 * §0.6), así que se serializa AQUÍ lo que se les inyecta — un discovery
 * lanzado desde Settings no puede solapar `send()` con las pantallas
 * montadas debajo que sondean vía useLiveReadings/readSensor (slot único
 * `pendingChunk` del pipe, contrato §2). Proxy en vez de objeto literal:
 * el resto de miembros delega intacto y la forma observable del
 * connector/handler original se preserva.
 */
function withQueuedTransport<T extends object>(target: T, methodName: keyof T & string): T {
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

/** Construye la pila de discovery sobre la sesión viva y ejecuta discover(). */
export async function runDiscovery(
  session: VgateStack,
  onProgress: (p: DidScanProgress) => void
): Promise<DiscoveryReport> {
  const service = new CodeDiscoveryService(
    new ObdPidScanner(withQueuedTransport(session.connector, 'send')),
    new UdsDidScanner(withQueuedTransport(session.connector, 'send')),
    discoveryRepository
  );
  return service.discover({ vehicleId: LOCAL_VEHICLE_ID, onProgress });
}
