import 'reflect-metadata';
import noble from '@stoprocent/noble';
import { config } from '@/config';
import { NobleBleBytePipe } from '@/infrastructure/ble/noble_ble_byte_pipe';
import { Elm327DeviceConnector, DEFAULT_ELM327_OPTIONS } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler, DEFAULT_UDS_OPTIONS } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';

/**
 * Standalone hardware-validation probe (SPEC 0011). Bypasses the HTTP API —
 * nothing in the current /api/devices or /api/sensors routes calls
 * IDeviceConnector.connect() yet (device bookkeeping and the real transport
 * are still separate; wiring them together is a future SPEC). Run this
 * directly to validate scan → connect → ELM327 init → UDS session → DID
 * read → ODX translation against the physical Vgate iCar Pro.
 *
 * Usage:
 *   npm run probe:ble                                    (list mode: scan and print nearby BLE devices)
 *   npm run probe:ble -- <MAC:AA:BB:CC:DD:EE:FF> [DID=IDE00193]   (connect + read mode)
 */
async function listNearbyDevices(scanTimeoutMs: number): Promise<void> {
  console.log(`Modo listado: escaneando ${scanTimeoutMs}ms por dispositivos BLE cercanos...`);
  await noble.waitForPoweredOnAsync(scanTimeoutMs);
  noble.on('discover', (peripheral) => {
    const name = peripheral.advertisement.localName || '(sin nombre)';
    console.log(`  ${peripheral.address}  rssi=${peripheral.rssi}  ${name}`);
  });
  await noble.startScanningAsync([], false);
  await new Promise((resolve) => setTimeout(resolve, scanTimeoutMs));
  await noble.stopScanningAsync();
  console.log('Listado terminado. Vuelve a ejecutar con la MAC del Vgate: npm run probe:ble -- <MAC>');
}

async function main(): Promise<void> {
  const address = process.argv[2] ?? process.env.VGATE_ADDRESS;
  const did = process.argv[3] ?? 'IDE00193';

  if (!address) {
    await listNearbyDevices(config.ble.scanTimeoutMs);
    return;
  }

  console.log(`Escaneando hasta ${config.ble.scanTimeoutMs}ms buscando ${address}...`);
  const pipe = new NobleBleBytePipe(config.ble);
  const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

  try {
    await connector.connect(address);
    console.log('✔ Conectado y secuencia de inicialización ELM327 completada.');

    const uds = new UDSHandler(connector, new MapDidCodec(defaultDidMap()), DEFAULT_UDS_OPTIONS);
    await uds.openSession('extended');
    console.log('✔ Sesión UDS extendida abierta.');

    const raw = await uds.readDataByIdentifier(did);
    console.log(`✔ Respuesta cruda para ${did}: 0x${raw.toString('hex')}`);

    const parsed = new ODXTranslator(loadOdxFormulas()).parse(did, raw);
    console.log(`✔ Valor interpretado: ${parsed.value} ${parsed.unit} (rango ${parsed.range[0]}–${parsed.range[1]})`);

    await uds.closeSession();
    console.log('Probe OK.');
  } catch (error) {
    console.error('✘ Probe falló:', error);
    process.exitCode = 1;
  } finally {
    await connector.disconnect().catch(() => undefined);
  }
}

main().then(() => {
  // @stoprocent/noble keeps a native handle open (BLE radio session) that
  // holds the event loop alive even after connector.disconnect(); force an
  // explicit exit so the script (unlike the long-running server) actually
  // terminates.
  process.exit(process.exitCode ?? 0);
});
