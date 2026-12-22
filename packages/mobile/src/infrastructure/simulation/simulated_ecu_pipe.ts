import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { logDebug, logInfo } from '@/lib/logger';
import { SCENARIOS, vehicleStateAt, type Scenario, type ScenarioId, type VehicleState } from './vehicle_model';

/**
 * ECU simulator - implements the `BleBytePipe` port as an ELM327 v1.5
 * over 11-bit CAN (ATH0, ATS0) connected to a simulated petrol engine. This way the
 * real stack (connector, parser, UDS, discovery, diagnostics) is tested end to end
 * without a car or adapter. Read-only: mode 04 answers NO DATA like any
 * other unsupported mode (the app never sends it).
 */

/** Synthetic VIN (fictitious WMI "ZZZ"); never a real VIN. */
export const SIM_VIN = 'ZZZSYNTHETC000001'; // 17 characters, no I/O/Q (invalid in a VIN)

type PidEncoder = (s: VehicleState, sc: Scenario) => number[];

const u8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
const u16 = (v: number): number[] => {
  const n = Math.max(0, Math.min(0xffff, Math.round(v)));
  return [n >> 8, n & 0xff];
};
const trim = (pct: number): number => u8((pct * 128) / 100 + 128);

/** Monitors (PID 01): misfire/fuel/components + catalyst, EVAP, O2 sensor and its heater. */
const NON_CONTINUOUS = 0x01 | 0x04 | 0x20 | 0x40;

/** SPEC 0059: pedal D raw bytes from OBDb's 2023 Ibiza capture (foot off / pressed). */
export const SIM_PEDAL_REST_RAW = 0x24;
export const SIM_PEDAL_PRESSED_RAW = 0xba;

const PIDS: Readonly<Record<number, PidEncoder>> = {
  0x01: (_s, sc) => [
    (sc.milOn ? 0x80 : 0) | sc.storedDtcs.length,
    0x07, // spark, continuous supported and complete
    NON_CONTINUOUS,
    sc.monitorsIncomplete ? NON_CONTINUOUS : 0
  ],
  0x03: (s) => [s.fuelSystemStatus, 0x00], // P1-6: fuel system status (bank 1)
  0x04: (s) => [u8((s.loadPct * 255) / 100)],
  0x05: (s) => [u8(s.coolantC + 40)],
  0x06: (s) => [trim(s.stftPct)],
  0x07: (s) => [trim(s.ltftPct)],
  0x0b: (s) => [u8(s.mapKPa)],
  0x0c: (s) => u16(s.rpm * 4),
  0x0d: (s) => [u8(s.speedKmh)],
  0x0f: (s) => [u8(s.intakeC + 40)],
  0x11: (s) => [u8((s.throttlePct * 255) / 100)],
  0x1f: (s) => u16(s.runTimeS),
  0x21: (_s, sc) => u16(sc.kmWithMil),
  0x2f: (s) => [u8((s.fuelLevelPct * 255) / 100)],
  0x30: (_s, sc) => [u8(sc.warmUpsSinceClear)],
  0x31: (_s, sc) => u16(sc.kmSinceClear),
  0x33: (s) => [u8(s.baroKPa)],
  0x42: (s) => u16(s.voltage * 1000),
  0x44: (s) => u16(s.commandedLambda * 32768), // P1-6: commanded lambda, 2/65536 per bit
  0x46: (s) => [u8(s.ambientC + 40)],
  // SPEC 0059: pedal D follows the throttle between OBDb's 2023 Ibiza rest (0x24 = 14.1 %) and pressed (0xBA = 72.9 %) raw values.
  0x49: (s) => [u8(SIM_PEDAL_REST_RAW + ((SIM_PEDAL_PRESSED_RAW - SIM_PEDAL_REST_RAW) * s.throttlePct) / 100)],
  0x4d: (_s, sc) => u16(sc.minutesWithMil),
  0x4e: (_s, sc) => u16(sc.minutesSinceClear),
  0x5c: (s) => [u8(s.oilC + 40)]
};

/** Supported-PID bitmap for the block starting at `base` (0x00, 0x20, 0x40...), with the "next block" bit. */
function supportBitmap(base: number): number[] | null {
  const pids = Object.keys(PIDS).map(Number);
  const maxPid = Math.max(...pids);
  if (base > maxPid) return null;
  let bits = 0;
  for (const pid of pids) if (pid > base && pid <= base + 0x20) bits |= 1 << (32 - (pid - base));
  if (maxPid > base + 0x20) bits |= 1; // supports the next block
  bits >>>= 0;
  return [bits >>> 24, (bits >>> 16) & 0xff, (bits >>> 8) & 0xff, bits & 0xff];
}

/** "P0301" → [0x03, 0x01]. */
export function encodeDtc(code: string): number[] {
  const type = 'PCBU'.indexOf(code[0]);
  const d = code.slice(1).split('').map((c) => parseInt(c, 16));
  return [(type << 6) | (d[0] << 4) | d[1], (d[2] << 4) | d[3]];
}

const hex = (bytes: number[]): string => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');

/** ELM327 format with ATH0/ATS0: one line if it fits in a CAN frame (<=7 bytes); otherwise ISO-TP "LLL\r0:...\r1:...". */
export function formatResponse(bytes: number[]): string {
  if (bytes.length <= 7) return hex(bytes);
  const lines = [bytes.length.toString(16).toUpperCase().padStart(3, '0'), `0:${hex(bytes.slice(0, 6))}`];
  for (let i = 6, n = 1; i < bytes.length; i += 7, n++) lines.push(`${(n % 16).toString(16).toUpperCase()}:${hex(bytes.slice(i, i + 7))}`);
  return lines.join('\r');
}

/** P1-1: response CAN-ID of each simulated ECU. */
export const ENGINE_ECU = '7E8';
export const TCM_ECU = '7E9';
/**
 * SPEC 0057: manufacturer DIDs modeled for the locked-sensor flow (synthetic, not from
 * any real car). Engine 0010 is only served in the extended session (default: 7F 22 7F),
 * engine 0020 needs SecurityAccess (always 7F 22 33), gearbox 0030 is a plain DID.
 */
export const SIM_DID_EXTENDED_ONLY = 0x0010;
export const SIM_DID_SECURITY_LOCKED = 0x0020;
export const SIM_DID_TCM = 0x0030;

/**
 * SPEC 0059: engine DIDs answered with OBDb's 2023 Seat Ibiza test responses (github.com/OBDb/Seat-Ibiza,
 * CC BY-SA 4.0): 24FC = 40 L, 11BD = 85.3 °C, 14CB = 3rd gear. The other OBDb catalog DIDs answer 7F 22 31.
 */
export const SIM_OBDB_DIDS: Readonly<Record<number, readonly number[]>> = {
  0x24fc: [0x01, 0x90],
  0x11bd: [0x0e, 0x00],
  0x14cb: [0x03]
};

/**
 * SPEC 0065 RF7 (vag_gateway only): engine DIDs found by the exploratory sweep. 00FF answers 11 bytes
 * (as on the real car, meaning unknown; synthetic values), 1146 a multi-frame answer, 1150 only in the
 * extended session (7F 22 22 before 10 03).
 */
export const SIM_SWEEP_ENGINE_DIDS: Readonly<Record<number, readonly number[]>> = {
  0x00ff: [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b],
  0x1146: [0x00, 0x2a, 0x00, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00, 0x04, 0x00, 0x05]
};
export const SIM_SWEEP_EXTENDED_ONLY = 0x1150;

/**
 * SPEC 0083 (vag_gateway only): uncatalogued engine DIDs that follow the driving cycle, for study trips
 * and `scripts/identify_codes.py`. Synthetic: 3A01 = rpm × 2, 3A02 = coolant as (°C + 48) / 0.75,
 * 3A03 = speed − 60 in tenths, signed; 3A04 never changes.
 */
export const SIM_STUDY_ENGINE_DIDS: Readonly<Record<number, (s: VehicleState) => number[]>> = {
  0x3a01: (s) => u16(s.rpm * 2),
  0x3a02: (s) => [u8((s.coolantC + 48) / 0.75)],
  0x3a03: (s) => u16(((s.speedKmh - 60) * 10 + 0x10000) % 0x10000),
  0x3a04: () => [0x2a]
};

type UdsSession = 'default' | 'extended';

/** SPEC 0061: synthetic identification of the simulated cluster 714 (not from any real car). */
export const SIM_UNIT_PART_NUMBER = 'ZZZ920SIM01'; // 11 chars: 22 F187 answers in 2 CAN frames
export const SIM_UNIT_SYSTEM_NAME = 'KOMB'; // 4 chars: 22 F197 fits in a single frame
/** SPEC 0061: simulated gateway-routed units (request → response CAN-ID). SPEC 0062: + HVAC 746, airbag 715. */
const SIM_UNITS: Readonly<Record<string, string>> = { '710': '77A', '714': '77E', '746': '7B0', '715': '77F' };

/**
 * SPEC 0062 RF7: unit catalog DIDs answered with OBDb's 2023 Seat Ibiza test responses
 * (github.com/OBDb/Seat-Ibiza tests/test_cases/2023, CC BY-SA 4.0): 714 2203 = 15,501 km, 1014 = 9.5 °C,
 * 202F = 97 °C; 710 2A0A = 15 °C; 746 2609 = 12 °C; 715 2353 = 0 crashes. Every other DID: 7F 22 31.
 */
export const SIM_UNIT_DIDS: Readonly<Record<string, Readonly<Record<number, readonly number[]>>>> = {
  '714': { 0x2203: [0x00, 0x3c, 0x8d], 0x1014: [0x77], 0x202f: [0x9b] },
  '710': { 0x2a0a: [0x37] },
  '746': { 0x2609: [0x7c] },
  '715': { 0x2353: [0x00] }
};
/** Adapter default receive filter (no AT CRA): the engine/gearbox family only. */
const DEFAULT_RECEIVE = /^7E[89A-F]$/;

/** Mode 01 PIDs declared by the gearbox ECU (besides the 00 bitmap). */
const TCM_PIDS: Readonly<Record<number, PidEncoder>> = { 0x0d: (s) => [u8(s.speedKmh)] };

/**
 * P1-1: ATH1/ATS0 format - each CAN frame with its CAN-ID and ISO-TP PCI visible,
 * padded to 8 bytes with 0xAA as real ECUs do.
 */
/**
 * SPEC 0063 RF7: fault memory of the simulated units (`19 02 FF`): DTC code, failure type, status.
 * 714 has two (one confirmed: its `19 06` extended data answers; the list needs two CAN frames);
 * 710 and 715 answer an empty list; 746 does not offer it (NRC 0x11).
 */
export const SIM_UNIT_FAULTS: Readonly<Record<string, ReadonlyArray<readonly [string, number, number]> | null>> = {
  '714': [
    ['B1234', 0x1b, 0x09], // testFailed + confirmed
    ['U0155', 0x00, 0x24] // pending + failedSinceLastClear
  ],
  '710': [],
  '715': [],
  '746': null
};
/** Raw `19 06` record data after the DTC + status (VAG layout unverified: kept as hex by the app). */
export const SIM_EXTENDED_DATA: readonly number[] = [0x01, 0x02, 0x02, 0x05, 0x03, 0x30, 0x39];

/** SPEC 0063 RF7: engine mode 06 tests (MID, TID, UAS, value, min, max); A3 fails (12 misfires > 10). */
export const SIM_MONITOR_TESTS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0x01, 0x01, 0x0b, 450, 100, 900],
  [0x21, 0x80, 0x01, 3, 0, 10],
  [0xa2, 0x0b, 0x24, 0, 0, 10],
  [0xa3, 0x0b, 0x24, 12, 0, 10],
  [0xa4, 0x0b, 0x24, 1, 0, 10]
];

/** `46 <base> A B C D`: test MIDs in this block + the next bitmap while a later test MID exists. */
function monitorBitmap(base: number): number[] {
  const bytes = [0, 0, 0, 0];
  const mark = (mid: number): void => {
    const i = mid - base - 1;
    bytes[i >> 3] |= 0x80 >> (i & 7);
  };
  for (const [mid] of SIM_MONITOR_TESTS) if (mid > base && mid <= base + 0x20) mark(mid);
  if (SIM_MONITOR_TESTS.some(([mid]) => mid > base + 0x20)) mark(base + 0x20);
  return [0x46, base, ...bytes];
}

/** Engine mode 06 answer; null = NO DATA. */
export function simMonitorAnswer(mid: number): number[] | null {
  if (mid % 0x20 === 0) {
    if (mid > 0 && !SIM_MONITOR_TESTS.some(([m]) => m > mid - 0x20)) return null;
    return monitorBitmap(mid);
  }
  const blocks = SIM_MONITOR_TESTS.filter(([m]) => m === mid);
  if (blocks.length === 0) return null;
  const w = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
  return [0x46, ...blocks.flatMap(([m, tid, uas, v, min, max]) => [m, tid, uas, ...w(v), ...w(min), ...w(max)])];
}

/** SPEC 0063 RF7: ReadDTCInformation of a simulated unit (only sub-functions 02 and 06 have data). */
function unitFaultReply(request: string, bytes: number[]): number[] {
  const faults = SIM_UNIT_FAULTS[request];
  if (faults === null || faults === undefined) return [0x7f, 0x19, 0x11];
  const records = faults.map(([code, ftb, status]) => [...encodeDtc(code), ftb, status]);
  if (bytes[1] === 0x02) return [0x59, 0x02, 0xff, ...records.flat()];
  if (bytes[1] === 0x06 && bytes.length >= 5) {
    const rec = records.find((r) => r[0] === bytes[2] && r[1] === bytes[3] && r[2] === bytes[4]);
    return rec ? [0x59, 0x06, ...rec, ...SIM_EXTENDED_DATA] : [0x7f, 0x19, 0x31];
  }
  return [0x7f, 0x19, 0x12];
}

export function formatResponseWithHeaders(canId: string, bytes: number[]): string {
  const pad = (b: number[]): number[] => [...b, ...Array(Math.max(0, 8 - b.length)).fill(0xaa)];
  if (bytes.length <= 7) return canId + hex(pad([bytes.length, ...bytes]));
  const lines = [canId + hex([0x10 | (bytes.length >> 8), bytes.length & 0xff, ...bytes.slice(0, 6)])];
  for (let i = 6, n = 1; i < bytes.length; i += 7, n++) lines.push(canId + hex(pad([0x20 | (n % 16), ...bytes.slice(i, i + 7)])));
  return lines.join('\r');
}

export interface SimulatedEcuOptions {
  readonly now?: () => number;
  /** Simulated latency per request (ms). 0 in tests. */
  readonly latencyMs?: number;
  /** Audit C1: the ECU rejects the extended session (10 03 → 7F 10 12), like many non-VAG cars. */
  readonly rejectExtendedSession?: boolean;
  /** SPEC 0061: the adapter answers `?` to AT CRA (no receive filter). */
  readonly noFilter?: boolean;
  /** SPEC 0061: the adapter answers `?` to AT FC … (no flow-control setup). */
  readonly noFlowControl?: boolean;
  /**
   * SPEC 0070: an old clone/ECU pair: `?` to the response-count digit, a multi-PID request answered
   * with the first PID only, a multi-DID request answered 7F 22 13 (incorrect message length).
   */
  readonly legacyClone?: boolean;
  /** SPEC 0070: the engine ignores mode 01 sent to its physical address 7E0 (functional 7DF only). */
  readonly noPhysicalObd?: boolean;
  /** SPEC 0065 RF7: every n-th `22` request (any ECU) answers 7F 22 21 (busy, repeat request). */
  readonly busyEvery?: number;
}

export class SimulatedEcuPipe implements BleBytePipe {
  private opened = false;
  private startedAt = 0;
  private readonly scenario: Scenario;
  private readonly now: () => number;
  private readonly latencyMs: number;
  private readonly rejectExtendedSession: boolean;
  private readonly noFilter: boolean;
  private readonly noFlowControl: boolean;
  private readonly legacyClone: boolean;
  private readonly noPhysicalObd: boolean;
  private readonly busyEvery: number;
  private didRequests = 0;
  /** SPEC 0061: AT CRA receive filter (null = adapter default) and AT FC flow control. */
  private receiveFilter: string | null = null;
  private fcHeader: string | null = null;
  private fcMode = 0;
  private readonly disconnectListeners = new Set<(error: Error) => void>();
  /** P1-1: simulated adapter state (ATH1 / ATSH). */
  private headersOn = false;
  private header = '7DF';
  /** SPEC 0057: diagnostic session per ECU (reset by ATZ). No S3 timeout modeled. */
  private engineSession: UdsSession = 'default';
  private tcmSession: UdsSession = 'default';
  /** Requests received (normalized ASCII command), for tests. */
  readonly requests: string[] = [];

  constructor(scenarioId: ScenarioId, options: SimulatedEcuOptions = {}) {
    this.scenario = SCENARIOS[scenarioId];
    this.now = options.now ?? Date.now;
    this.latencyMs = options.latencyMs ?? 30;
    this.rejectExtendedSession = options.rejectExtendedSession ?? false;
    this.noFilter = options.noFilter ?? false;
    this.noFlowControl = options.noFlowControl ?? false;
    this.legacyClone = options.legacyClone ?? false;
    this.noPhysicalObd = options.noPhysicalObd ?? false;
    this.busyEvery = options.busyEvery ?? 0;
  }

  onDisconnected(listener: (error: Error) => void): () => void {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  /** Audit C2: simulates a BLE drop (adapter unplugged). The in-flight request fails with ConnectionError. */
  simulateLinkLoss(): void {
    if (!this.opened) return;
    this.opened = false;
    logInfo('sim_ecu', 'simulated link loss', { scenario: this.scenario.id });
    const error = new ConnectionError('SimulatedEcuPipe: enlace perdido (simulado).');
    for (const listener of [...this.disconnectListeners]) listener(error);
  }

  async open(address: string): Promise<void> {
    this.opened = true;
    this.startedAt = this.now();
    logInfo('sim_ecu', 'simulated ECU opened', { address, scenario: this.scenario.id });
  }

  async close(): Promise<void> {
    if (this.opened) logInfo('sim_ecu', 'simulated ECU closed', { scenario: this.scenario.id });
    this.opened = false;
  }

  isOpen(): boolean {
    return this.opened;
  }

  async drain(): Promise<void> {
    return undefined;
  }

  async writeAndRead(data: Buffer): Promise<Buffer> {
    if (!this.opened) throw new ConnectionError('SimulatedEcuPipe: writeAndRead before open()');
    const cmd = data.toString('ascii').toUpperCase().replace(/[\s\r\n]/g, '');
    this.requests.push(cmd);
    const reply = this.reply(cmd);
    logDebug('sim_ecu', 'request', { cmd, reply: reply.replace(/\r/g, '|'), scenario: this.scenario.id });
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    if (!this.opened) throw new ConnectionError('SimulatedEcuPipe: enlace perdido durante la petición.');
    return Buffer.from(`${reply}\r\r>`, 'ascii');
  }

  /** Current state (for the simulator UI and tests). */
  state(): VehicleState {
    return vehicleStateAt(this.now() - this.startedAt, this.scenario);
  }

  /**
   * P1-1: response according to the current header. 7DF (broadcast) → all ECUs answer
   * that have something to say; 7E0 → engine only; 7E1 → gearbox only. With ATH0 the
   * responses come out one after another without CAN-ID (like a real ELM327).
   */
  private reply(command: string): string {
    let cmd = command;
    if (cmd === 'ATZ') {
      this.headersOn = false;
      this.header = '7DF';
      this.engineSession = 'default';
      this.tcmSession = 'default';
      this.receiveFilter = null;
      this.fcHeader = null;
      this.fcMode = 0;
    }
    const adapter = this.adapterCommand(cmd);
    if (adapter !== null) return adapter;
    if (cmd === 'ATH1' || cmd === 'ATH0') this.headersOn = cmd === 'ATH1';
    if (/^ATSH[0-9A-F]{3}$/.test(cmd)) this.header = cmd.slice(4);
    // SPEC 0070: an odd trailing hex digit is the ELM327 response-count hint (frames to wait for).
    let hint: number | null = null;
    if (!cmd.startsWith('AT') && /^[0-9A-F]+$/.test(cmd) && cmd.length % 2 === 1 && cmd.length > 2 && !this.legacyClone) {
      hint = parseInt(cmd.slice(-1), 16);
      cmd = cmd.slice(0, -1);
      if (hint === 0) return '?';
    }
    if (cmd.startsWith('AT') || !/^[0-9A-F]+$/.test(cmd) || cmd.length % 2 !== 0) return this.engineReply(cmd) as string;
    if (this.scenario.ecuOff) return 'UNABLE TO CONNECT'; // ELM327 with ATSP0 and no ECU answering
    const bytes = cmd.match(/../g)!.map((b) => parseInt(b, 16));
    if (bytes[0] === 0x22 && this.busyEvery > 0 && ++this.didRequests % this.busyEvery === 0) {
      const target = this.header === '7DF' || this.header === '7E0' ? ENGINE_ECU : (SIM_UNITS[this.header] ?? TCM_ECU);
      return this.formatAnswer(target, [0x7f, 0x22, 0x21]);
    }
    const answers: Array<[string, number[]]> = [];
    const ignoredPhysical = this.noPhysicalObd && this.header === '7E0' && bytes[0] === 0x01;
    if ((this.header === '7DF' || this.header === '7E0') && !ignoredPhysical) {
      const engine = this.engineReply(cmd);
      if (Array.isArray(engine)) answers.push([ENGINE_ECU, engine]);
    }
    if (this.scenario.tcm && (this.header === '7DF' || this.header === '7E1')) {
      const tcm = this.tcmReply(bytes);
      if (tcm) answers.push([TCM_ECU, tcm]);
    }
    const unit = this.scenario.vagUnits ? SIM_UNITS[this.header] : undefined;
    if (unit) {
      const resp = this.unitReply(this.header, bytes);
      if (resp) answers.push([unit, resp]);
    }
    const heard = answers.filter(([id]) => (this.receiveFilter === null ? DEFAULT_RECEIVE.test(id) : id === this.receiveFilter));
    if (heard.length === 0) return 'NO DATA';
    const text = heard.map(([id, b]) => this.formatAnswer(id, b)).join('\r');
    // SPEC 0070: the adapter stops after `hint` frames (one line per frame with headers on).
    return hint !== null && this.headersOn ? text.split('\r').slice(0, hint).join('\r') : text;
  }

  /**
   * SPEC 0061: a unit's multi-frame answer only continues past the first frame if the adapter
   * sends flow control to the unit's request id (AT FC SM 1 + AT FC SH <req>), as on a real bus.
   */
  private formatAnswer(id: string, bytes: number[]): string {
    const text = this.headersOn ? formatResponseWithHeaders(id, bytes) : formatResponse(bytes);
    const unitRequest = Object.keys(SIM_UNITS).find((req) => SIM_UNITS[req] === id);
    if (!unitRequest || bytes.length <= 7 || (this.fcMode === 1 && this.fcHeader === unitRequest)) return text;
    return text.split('\r').slice(0, this.headersOn ? 1 : 2).join('\r');
  }

  /** SPEC 0061: AT CRA / AT AR / AT FC …; null for any other command. */
  private adapterCommand(cmd: string): string | null {
    if (cmd === 'ATAR') {
      this.receiveFilter = null;
      return 'OK';
    }
    if (cmd.startsWith('ATCRA')) {
      if (this.noFilter) return '?';
      const id = cmd.slice(5);
      if (id !== '' && !/^[0-9A-F]{3}$/.test(id)) return '?';
      this.receiveFilter = id === '' ? null : id;
      return 'OK';
    }
    if (cmd.startsWith('ATFC')) {
      if (this.noFlowControl) return '?';
      if (/^ATFCSH[0-9A-F]{3}$/.test(cmd)) this.fcHeader = cmd.slice(6);
      else if (/^ATFCSM[0-2]$/.test(cmd)) this.fcMode = Number(cmd.slice(6));
      else if (!/^ATFCSD([0-9A-F]{2}){1,5}$/.test(cmd)) return '?';
      return 'OK';
    }
    return null;
  }

  /** SPEC 0061: gateway-routed units, read-only (TesterPresent, identification and SPEC 0062 catalog DIDs). */
  private unitReply(request: string, bytes: number[]): number[] | null {
    const [service] = bytes;
    if (service === 0x3e) return [0x7e, 0x00];
    if (service === 0x19) return unitFaultReply(request, bytes);
    if (service !== 0x22 || bytes.length < 3) return [0x7f, service, 0x11]; // serviceNotSupported
    const did = (bytes[1] << 8) | bytes[2];
    const ascii = (s: string): number[] => [...Buffer.from(s, 'ascii')];
    if (request === '714' && did === 0xf187) return [0x62, 0xf1, 0x87, ...ascii(SIM_UNIT_PART_NUMBER)];
    if (request === '714' && did === 0xf197) return [0x62, 0xf1, 0x97, ...ascii(SIM_UNIT_SYSTEM_NAME)];
    const data = SIM_UNIT_DIDS[request]?.[did];
    if (data) return [0x62, did >> 8, did & 0xff, ...data];
    return [0x7f, 0x22, 0x31];
  }

  /** SPEC 0057: DiagnosticSessionControl of one ECU; returns the response and the new session. */
  private sessionControl(sub: number | undefined, current: UdsSession): [number[], UdsSession] {
    if (sub === 0x03 && this.rejectExtendedSession) return [[0x7f, 0x10, 0x12], current]; // subFunctionNotSupported
    const next: UdsSession = sub === 0x03 ? 'extended' : 'default';
    return [[0x50, sub ?? 0x03, 0x00, 0x32, 0x01, 0xf4], next];
  }

  /** Gearbox ECU: bitmap 01 00 (PID 0D only), speed, its DTCs in 03/07 and (SPEC 0057) minimal UDS. */
  private tcmReply(bytes: number[]): number[] | null {
    const [mode, pid] = bytes;
    const sc = this.scenario;
    if (mode === 0x3e) return [0x7e, 0x00];
    if (mode === 0x10) {
      const [resp, next] = this.sessionControl(pid, this.tcmSession);
      this.tcmSession = next;
      return resp;
    }
    if (mode === 0x22) {
      const did = (bytes[1] << 8) | bytes[2];
      return did === SIM_DID_TCM ? [0x62, 0x00, 0x30, 0x03] : [0x7f, 0x22, 0x31]; // 3rd gear
    }
    if (mode === 0x01 && pid === 0x00) return [0x41, 0x00, 0x00, 0x08, 0x00, 0x00];
    if (mode === 0x01 && TCM_PIDS[pid]) return [0x41, pid, ...TCM_PIDS[pid](this.state(), sc)];
    if (mode === 0x03) return [0x43, sc.tcmStoredDtcs.length, ...sc.tcmStoredDtcs.flatMap(encodeDtc)];
    if (mode === 0x07) return [0x47, 0x00];
    return null;
  }

  /** Engine ECU: string = literal response (AT, error); number[] = response bytes. */
  private engineReply(cmd: string): string | number[] {
    const sc = this.scenario;
    if (cmd === 'ATZ' || cmd === 'ATI') return 'ELM327 v1.5';
    if (cmd === 'ATRV') return `${this.state().voltage.toFixed(1)}V`;
    if (cmd === 'ATDP') return 'ISO 15765-4 (CAN 11/500)';
    if (cmd.startsWith('AT')) return 'OK';
    if (!/^[0-9A-F]+$/.test(cmd) || cmd.length % 2 !== 0) return '?';
    const bytes = cmd.match(/../g)!.map((b) => parseInt(b, 16));
    const [mode, pid] = bytes;
    switch (mode) {
      case 0x01:
        return bytes.length > 2 ? this.multiMode01(bytes.slice(1)) : this.mode01(pid);
      case 0x02:
        return this.mode02(pid);
      case 0x03:
        return [0x43, sc.storedDtcs.length, ...sc.storedDtcs.flatMap(encodeDtc)];
      case 0x07:
        return [0x47, sc.pendingDtcs.length, ...sc.pendingDtcs.flatMap(encodeDtc)];
      case 0x09:
        if (pid === 0x00) return [0x49, 0x00, 0x40, 0x00, 0x00, 0x00]; // PID 02 (VIN) only
        if (pid === 0x02) return [0x49, 0x02, 0x01, ...Buffer.from(SIM_VIN, 'ascii')];
        return 'NO DATA';
      case 0x10: {
        const [resp, next] = this.sessionControl(pid, this.engineSession);
        this.engineSession = next;
        return resp;
      }
      case 0x3e:
        return [0x7e, 0x00]; // TesterPresent positivo
      case 0x22:
        return bytes.length > 3 ? this.multiEngineDid(bytes.slice(1)) : this.engineDid((bytes[1] << 8) | bytes[2]);
      // SPEC 0063 RF7 (vag_gateway only): own fault memory = its stored DTCs, mode 06, NRC 0x11 to 0A.
      case 0x19:
        if (!sc.vagUnits || pid !== 0x02) return 'NO DATA';
        return [0x59, 0x02, 0xff, ...sc.storedDtcs.flatMap((c) => [...encodeDtc(c), 0x00, 0x09])];
      case 0x06: {
        const answer = sc.vagUnits ? simMonitorAnswer(pid ?? 0) : null;
        return answer ?? 'NO DATA';
      }
      case 0x0a:
        return sc.vagUnits ? [0x7f, 0x0a, 0x11] : 'NO DATA';
      default:
        return 'NO DATA';
    }
  }

  /** SPEC 0057: engine manufacturer DIDs; the rest answer requestOutOfRange. */
  private engineDid(did: number): number[] {
    if (did === SIM_DID_SECURITY_LOCKED) return [0x7f, 0x22, 0x33];
    if (did === SIM_DID_EXTENDED_ONLY) {
      if (this.engineSession !== 'extended') return [0x7f, 0x22, 0x7f]; // serviceNotSupportedInActiveSession
      return [0x62, 0x00, 0x10, u8(this.state().oilC + 40)];
    }
    const obdb = SIM_OBDB_DIDS[did];
    if (obdb) return [0x62, did >> 8, did & 0xff, ...obdb];
    if (this.scenario.vagUnits) {
      const sweep = SIM_SWEEP_ENGINE_DIDS[did];
      if (sweep) return [0x62, did >> 8, did & 0xff, ...sweep];
      const study = SIM_STUDY_ENGINE_DIDS[did];
      if (study) return [0x62, did >> 8, did & 0xff, ...study(this.state())];
      if (did === SIM_SWEEP_EXTENDED_ONLY) return this.engineSession === 'extended' ? [0x62, 0x11, 0x50, 0x5a] : [0x7f, 0x22, 0x22];
    }
    return [0x7f, 0x22, 0x31];
  }

  /** SPEC 0070: `01 P1 P2…` → `41 P1 data P2 data…` with the supported PIDs only (legacy: first PID only). */
  private multiMode01(pids: number[]): string | number[] {
    const asked = this.legacyClone ? pids.slice(0, 1) : pids;
    const parts = asked.flatMap((pid) => {
      const one = this.mode01(pid);
      return Array.isArray(one) ? one.slice(1) : [];
    });
    return parts.length === 0 ? 'NO DATA' : [0x41, ...parts];
  }

  /** SPEC 0070: `22 D1 D2…` → `62 D1 data D2 data…` (positive ones only; none → 7F 22 31; legacy → 7F 22 13). */
  private multiEngineDid(rest: number[]): number[] {
    if (this.legacyClone || rest.length % 2 !== 0) return [0x7f, 0x22, 0x13];
    const parts: number[] = [];
    for (let i = 0; i < rest.length; i += 2) {
      const one = this.engineDid((rest[i] << 8) | rest[i + 1]);
      if (one[0] === 0x62) parts.push(...one.slice(1));
    }
    return parts.length === 0 ? [0x7f, 0x22, 0x31] : [0x62, ...parts];
  }

  private mode01(pid: number): string | number[] {
    if (pid % 0x20 === 0) {
      const bitmap = supportBitmap(pid);
      return bitmap ? [0x41, pid, ...bitmap] : 'NO DATA';
    }
    const enc = PIDS[pid];
    if (!enc) return 'NO DATA';
    const s = this.state();
    // With the engine stopped the ECU keeps responding (ignition on), as in the real car.
    return [0x41, pid, ...enc(s, this.scenario)];
  }

  /** Freeze frame 0: values frozen at the moment of the first confirmed DTC (warm engine, 2,400 rpm). */
  private mode02(pid: number): string | number[] {
    const first = this.scenario.storedDtcs[0];
    if (!first) return pid === 0x02 ? [0x42, 0x02, 0x00, 0x00, 0x00] : 'NO DATA';
    if (pid === 0x02) return [0x42, 0x02, 0x00, ...encodeDtc(first)];
    const enc = PIDS[pid];
    if (!enc || pid === 0x01) return 'NO DATA';
    const frozen = vehicleStateAt(5_000 + 300_000 + 47_000, this.scenario); // cruising, already warm
    return [0x42, pid, 0x00, ...enc(frozen, this.scenario)];
  }
}
