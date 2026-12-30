/** SPEC 0061 — gateway-routed units: capability probe, receive filter, flow control (AC2, AC3). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { Elm327DeviceConnector } from './elm327_device_connector';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { ConnectionError } from '@/core/exceptions/connection_error';

function harness(reply: (line: string) => string) {
  const sent: string[] = [];
  const writeAndRead = jest.fn(async (b: Buffer) => {
    const line = b.toString('ascii').replace('\r', '');
    sent.push(line);
    return Buffer.from(reply(line) + '\r>', 'ascii');
  });
  const pipe: BleBytePipe = { open: jest.fn(async () => undefined), close: jest.fn(async () => undefined), isOpen: () => true, writeAndRead, drain: jest.fn(async () => undefined) };
  return { connector: new Elm327DeviceConnector(pipe), sent };
}

const ok = (l: string): string | null => (l.startsWith('AT') ? 'OK' : null);
const TP = Buffer.from([0x3e, 0x00]);
const PROBE = ['ATCRA7E8', 'ATCRA', 'ATFCSM0'];
const UNIT_714 = ['ATSH714', 'ATCRA77E', 'ATFCSH714', 'ATFCSD300000', 'ATFCSM1'];

describe('capability probe (RF2, lazy)', () => {
  it('connect is unchanged: no AT CRA / AT FC, capabilities unknown until a unit is addressed', async () => {
    const { connector, sent } = harness((l) => ok(l) ?? '7E8027E00AAAAAAAAAA');
    await connector.connect('X');
    expect(sent.slice(sent.indexOf('ATSP0') + 1)).toEqual(['ATSH7E0']);
    expect(connector.capabilities()).toBeNull();
    await connector.send(TP, '7E1').catch(() => undefined);
    await connector.send(Buffer.from([0x01, 0x00]));
    expect(sent.some((l) => l.startsWith('ATCRA') || l.startsWith('ATFC'))).toBe(false);
    expect(connector.capabilities()).toBeNull();
  });

  it('probes ATCRA7E8 + ATCRA + ATFCSM0 once, right before the first unit request', async () => {
    const { connector, sent } = harness((l) => ok(l) ?? '77E027E00AAAAAAAAAA');
    await connector.connect('X');
    sent.length = 0;
    await connector.send(TP, '714');
    await connector.send(TP, '710').catch(() => undefined);
    expect(sent.slice(0, 9)).toEqual([...PROBE, ...UNIT_714, '3E00']);
    expect(sent.filter((l) => l === 'ATCRA7E8')).toHaveLength(1);
    expect(connector.capabilities()).toEqual({ canFilter: true, canFlowControl: true });
  });

  it('a "?" to ATCRA or ATFCSM0 lowers the capability without failing anything', async () => {
    const { connector } = harness((l) => (l.startsWith('ATCRA') || l.startsWith('ATFC') ? '?' : ok(l) ?? '7E8027E00AAAAAAAAAA'));
    await connector.connect('X');
    await expect(connector.send(TP, '714')).rejects.toBeInstanceOf(AdapterUnsupportedError);
    expect(connector.isConnected()).toBe(true);
    expect(connector.capabilities()).toEqual({ canFilter: false, canFlowControl: false });
    await expect(connector.send(TP)).resolves.toEqual(Buffer.from([0x7e, 0x00]));
  });

  it('an adapter that takes ATCRA7E8 but not the bare reset gets ATAR, and units are skipped', async () => {
    const { connector, sent } = harness((l) => (l === 'ATCRA' ? '?' : ok(l) ?? '7E9027E00AAAAAAAAAA'));
    await connector.connect('X');
    sent.length = 0;
    await expect(connector.send(TP, '714')).rejects.toBeInstanceOf(AdapterUnsupportedError);
    expect(sent.slice(0, 3)).toEqual(['ATCRA7E8', 'ATCRA', 'ATAR']);
    expect(connector.capabilities()?.canFilter).toBe(false);
  });

  it('a failed restore when leaving a unit leaves the header on the unit (never 7E0 behind a 77E filter)', async () => {
    let failRestore = false;
    const { connector, sent } = harness((l) => (l === 'ATCRA' && failRestore ? 'BUFFER FULL' : ok(l) ?? (l.startsWith('22') ? '7E803620093AAAAAAAA' : '77E027E00AAAAAAAAAA')));
    await connector.connect('X');
    await connector.send(TP, '714');
    failRestore = true;
    sent.length = 0;
    await expect(connector.send(Buffer.from([0x22, 0x00, 0x93]))).rejects.toThrow(/ATCRA/);
    expect(sent).toEqual(['ATCRA', 'ATCRA']); // not acknowledged: repeated once, and the header stays
    failRestore = false;
    sent.length = 0;
    await expect(connector.send(Buffer.from([0x22, 0x00, 0x93]))).resolves.toEqual(Buffer.from([0x62, 0x00, 0x93]));
    expect(sent).toEqual(['ATCRA', 'ATFCSM0', 'ATSH7E0', '220093']);
  });

  it('a link loss during the probe propagates', async () => {
    const pipe: BleBytePipe = {
      open: jest.fn(async () => undefined),
      close: jest.fn(async () => undefined),
      isOpen: () => true,
      drain: jest.fn(async () => undefined),
      writeAndRead: jest.fn(async (b: Buffer) => {
        if (b.toString('ascii').startsWith('ATCRA7E8')) throw new ConnectionError('link lost');
        return Buffer.from('OK\r>', 'ascii');
      })
    };
    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect('X');
    await expect(connector.send(TP, '714')).rejects.toBeInstanceOf(ConnectionError);
  });

  it('a new connection probes again', async () => {
    const { connector, sent } = harness((l) => ok(l) ?? '77E027E00AAAAAAAAAA');
    await connector.connect('X');
    await connector.send(TP, '714');
    await connector.connect('X');
    expect(connector.capabilities()).toBeNull();
    sent.length = 0;
    await connector.send(TP, '714');
    expect(sent.slice(0, 3)).toEqual(PROBE);
  });
});

describe('per-unit addressing (RF3, AC2)', () => {
  it('714 sets header, filter and flow control once, picks 77E; 7E0/7DF restore the defaults', async () => {
    const { connector, sent } = harness((l) => ok(l) ?? (l === '3E00' ? '77E027E00AAAAAAAAAA' : l.startsWith('01') ? '7E8064100BE3EA813' : '7E803620093AAAAAAAA'));
    await connector.connect('X');
    sent.length = 0;
    expect(await connector.send(TP, '714')).toEqual(Buffer.from([0x7e, 0x00]));
    await connector.send(TP, '714');
    expect(sent).toEqual([...PROBE, ...UNIT_714, '3E00', '3E00']);
    sent.length = 0;
    await connector.send(Buffer.from([0x22, 0x00, 0x93]));
    expect(sent).toEqual(['ATCRA', 'ATFCSM0', 'ATSH7E0', '220093']);
    sent.length = 0;
    await connector.send(TP, '714');
    await connector.send(Buffer.from([0x01, 0x00]));
    expect(sent).toEqual([...UNIT_714, '3E00', 'ATCRA', 'ATFCSM0', 'ATSH7DF', '0100']);
  });

  it('switching unit to unit re-targets the filter and the flow-control header', async () => {
    const { connector, sent } = harness((l) => ok(l) ?? '77A027E00AAAAAAAAAA');
    await connector.connect('X');
    await connector.send(TP, '714').catch(() => undefined);
    sent.length = 0;
    await connector.send(TP, '710');
    expect(sent).toEqual(['ATSH710', 'ATCRA77A', 'ATFCSH710', 'ATFCSD300000', 'ATFCSM1', '3E00']);
  });

  it('only another unit answering → NO DATA for the target', async () => {
    const { connector } = harness((l) => ok(l) ?? '77A027E00AAAAAAAAAA');
    await connector.connect('X');
    await expect(connector.send(TP, '714')).rejects.toThrow(/NO DATA/);
  });

  it('reassembles a multi-frame 77E answer', async () => {
    const { connector } = harness((l) => ok(l) ?? '77E100A62F187354631\r77E2130393230AAAAAA');
    await connector.connect('X');
    expect((await connector.send(Buffer.from([0x22, 0xf1, 0x87]), '714')).toString('latin1')).toBe('b\xf1\x875F10920');
  });

  it('7Ex targets never touch the filter (byte-identical to SPEC 0057)', async () => {
    const { connector, sent } = harness((l) => ok(l) ?? '7E9027E00AAAAAAAAAA');
    await connector.connect('X');
    sent.length = 0;
    await connector.send(TP, '7E1');
    await connector.send(TP);
    expect(sent).toEqual(['ATSH7E1', '3E00', 'ATSH7E0', '3E00']);
  });
});

describe('degraded adapters (RF3, AC3)', () => {
  it('without a receive filter, unit targets throw AdapterUnsupportedError and no request reaches the bus', async () => {
    const { connector, sent } = harness((l) => (l.startsWith('ATCRA') ? '?' : ok(l) ?? '7E8027E00AAAAAAAAAA'));
    await connector.connect('X');
    sent.length = 0;
    await expect(connector.send(TP, '714')).rejects.toBeInstanceOf(AdapterUnsupportedError);
    await expect(connector.send(TP, '710')).rejects.toBeInstanceOf(AdapterUnsupportedError);
    expect(sent.filter((l) => !l.startsWith('ATCRA') && !l.startsWith('ATFC'))).toEqual([]);
  });

  it('without flow control a single frame still works and no FC command is sent', async () => {
    const { connector, sent } = harness((l) => (l.startsWith('ATFC') ? '?' : ok(l) ?? '77E027E00AAAAAAAAAA'));
    await connector.connect('X');
    await connector.send(TP, '714');
    sent.length = 0;
    await connector.send(TP);
    await connector.send(TP, '714');
    expect(sent).toEqual(['ATCRA', 'ATSH7E0', '3E00', 'ATSH714', 'ATCRA77E', '3E00']);
  });

  it('without flow control a multi-frame first frame yields AdapterUnsupportedError (not retried)', async () => {
    const { connector, sent } = harness((l) => (l.startsWith('ATFC') ? '?' : ok(l) ?? '77E100A62F187354631'));
    await connector.connect('X');
    sent.length = 0;
    await expect(connector.send(Buffer.from([0x22, 0xf1, 0x87]), '714')).rejects.toBeInstanceOf(AdapterUnsupportedError);
    expect(sent.filter((l) => l === '22F187')).toHaveLength(1);
  });

  it('an FC setup rejected at use time degrades to single-frame for the session', async () => {
    const { connector, sent } = harness((l) => (l.startsWith('ATFCSH') ? '?' : ok(l) ?? '77E027E00AAAAAAAAAA'));
    await connector.connect('X');
    await expect(connector.send(TP, '714')).resolves.toEqual(Buffer.from([0x7e, 0x00]));
    expect(connector.capabilities()?.canFlowControl).toBe(false);
    sent.length = 0;
    await connector.send(TP, '710').catch(() => undefined);
    expect(sent.some((l) => l.startsWith('ATFC'))).toBe(false);
  });
});
