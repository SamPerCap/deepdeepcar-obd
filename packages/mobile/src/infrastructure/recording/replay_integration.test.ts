jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

/**
 * SPEC 0044 CA3 — grabar una sesión contra un ECU simulado (pila real
 * connector + UDS + discovery) y reproducirla con ReplayBleBytePipe: discovery
 * completo + 10 lecturas de modo 01 dan los mismos valores.
 */
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import type { SessionTrace, TraceFrame } from '@/core/value_objects/session_trace';
import { parseTraceJsonl, serializeTraceJsonl, SessionTraceSchema } from '@/core/value_objects/session_trace';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { RecordingBleBytePipe } from './recording_byte_pipe';
import { ReplayBleBytePipe } from './replay_byte_pipe';
import demoTraceJson from '../../../assets/traces/demo_gasolina.json';

/** ECU simulado: AT → OK, 1003 positivo, 0100 con 0C/0D soportados, DID 0x0010 soportado, rpm que cambia en cada lectura. */
function simulatedEcu(): BleBytePipe {
  let open = false;
  let rpmTick = 0;
  const reply = (cmd: string): string => {
    if (cmd.startsWith('AT')) return 'OK';
    if (cmd === '1003') return '5003003201F4';
    if (cmd === '0100') return '41000018 0000'.replace(' ', '');
    if (cmd === '010C') {
      const raw = (800 + 100 * rpmTick++) * 4;
      return '410C' + raw.toString(16).toUpperCase().padStart(4, '0');
    }
    if (cmd === '010D') return '410D2A';
    if (cmd === '220010') return '62001042';
    return 'NO DATA';
  };
  return {
    open: async () => void (open = true),
    close: async () => void (open = false),
    isOpen: () => open,
    drain: async () => undefined,
    writeAndRead: async (data) => {
      const cmd = data.toString('ascii').toUpperCase().replace(/[\s\r]/g, '');
      return Buffer.from(reply(cmd) + '\r\r>', 'ascii');
    }
  };
}

function memoryRepo(): ICodeCatalogRepository {
  return { save: async () => undefined, load: async () => null };
}

async function runSession(pipe: BleBytePipe): Promise<{ codes: unknown; reads: string[] }> {
  const connector = new Elm327DeviceConnector(pipe);
  const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
  await connector.connect('AA:BB:CC:DD:EE:FF');
  await handler.openSession('extended');
  const service = new CodeDiscoveryService(new ObdPidScanner(connector), new UdsDidScanner(connector), memoryRepo());
  const report: DiscoveryReport = await service.discover({
    vehicleId: 'v',
    options: { didRange: { start: 0x0000, end: 0x0012 }, delayMs: 0 }
  });
  const reads: string[] = [];
  for (let i = 0; i < 10; i++) {
    reads.push((await connector.send(Buffer.from([0x01, i % 2 === 0 ? 0x0c : 0x0d]))).toString('hex'));
  }
  await connector.disconnect();
  return { codes: report.codes.map((c) => ({ ...c.toJSON(), lastSeenAt: undefined, firstSeenAt: undefined })), reads };
}

describe('Replay of a recorded session through the real stack (SPEC 0044 CA3)', () => {
  it('discovery + 10 mode-01 reads give the same values when replayed', async () => {
    const frames: TraceFrame[] = [];
    const recorded = await runSession(new RecordingBleBytePipe(simulatedEcu(), { append: (f) => void frames.push(f) }));
    const trace: SessionTrace = parseTraceJsonl(
      serializeTraceJsonl({
        header: { format: 'ddc-trace', version: 1, startedAt: null, appVersion: 't', adapter: {}, note: '' },
        frames
      })
    );

    const replayed = await runSession(new ReplayBleBytePipe(trace, { delayMs: 0 }));

    expect(replayed.reads).toEqual(recorded.reads);
    expect(replayed.codes).toEqual(recorded.codes);
    expect(new Set(recorded.reads).size).toBeGreaterThan(2); // rpm cambia: el ciclo de rx no es trivial
  });

  it('the bundled synthetic demo trace is valid, VIN-free, and drives connect + session + reads', async () => {
    const demo = SessionTraceSchema.parse(demoTraceJson);
    const ascii = demo.frames.map((f) => Buffer.from(f.hex, 'hex').toString('ascii')).join('');
    expect(ascii).not.toMatch(/0902|22F190/);
    expect(demo.header.startedAt).toBeNull();

    const pipe = new ReplayBleBytePipe(demo, { delayMs: 0 });
    const connector = new Elm327DeviceConnector(pipe);
    const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
    await connector.connect('DEMO');
    await handler.openSession('extended');
    const pids = await new ObdPidScanner(connector).scanSupportedPids();
    expect(pids).toEqual([0x04, 0x05, 0x0c, 0x0d, 0x0f, 0x11]);
    const rpm1 = await connector.send(Buffer.from([0x01, 0x0c]));
    const rpm2 = await connector.send(Buffer.from([0x01, 0x0c]));
    expect(rpm1[0]).toBe(0x41);
    expect(rpm1.equals(rpm2)).toBe(false);
    await connector.disconnect();
  });
});
