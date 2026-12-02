import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { logDebug, logInfo } from '@/lib/logger';
import { SCENARIOS, vehicleStateAt, type Scenario, type ScenarioId, type VehicleState } from './vehicle_model';

/**
 * Simulador de ECU — implementa el puerto `BleBytePipe` como un ELM327 v1.5
 * sobre CAN 11 bit (ATH0, ATS0) conectado a un motor gasolina simulado. Así la
 * pila real (connector, parser, UDS, discovery, diagnóstico) se prueba entera
 * sin coche ni adaptador. Solo lectura: modo 04 responde NO DATA como cualquier
 * otro modo no soportado (la app nunca lo envía).
 */

/** VIN sintético (WMI ficticio "ZZZ"); nunca un VIN real. */
export const SIM_VIN = 'ZZZSYNTHETC000001'; // 17 caracteres, sin I/O/Q (inválidas en un VIN)

type PidEncoder = (s: VehicleState, sc: Scenario) => number[];

const u8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
const u16 = (v: number): number[] => {
  const n = Math.max(0, Math.min(0xffff, Math.round(v)));
  return [n >> 8, n & 0xff];
};
const trim = (pct: number): number => u8((pct * 128) / 100 + 128);

/** Monitores (PID 01): misfire/fuel/componentes + catalizador, EVAP, sonda O2 y su calefactor. */
const NON_CONTINUOUS = 0x01 | 0x04 | 0x20 | 0x40;

const PIDS: Readonly<Record<number, PidEncoder>> = {
  0x01: (_s, sc) => [
    (sc.milOn ? 0x80 : 0) | sc.storedDtcs.length,
    0x07, // spark, continuos soportados y completos
    NON_CONTINUOUS,
    sc.monitorsIncomplete ? NON_CONTINUOUS : 0
  ],
  0x03: (s) => [s.fuelSystemStatus, 0x00], // P1-6: estado del sistema de combustible (banco 1)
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
  0x44: (s) => u16(s.commandedLambda * 32768), // P1-6: lambda comandada, 2/65536 por bit
  0x46: (s) => [u8(s.ambientC + 40)],
  0x4d: (_s, sc) => u16(sc.minutesWithMil),
  0x4e: (_s, sc) => u16(sc.minutesSinceClear),
  0x5c: (s) => [u8(s.oilC + 40)]
};

/** Bitmap de PIDs soportados para el bloque que empieza en `base` (0x00, 0x20, 0x40…), con el bit "siguiente bloque". */
function supportBitmap(base: number): number[] | null {
  const pids = Object.keys(PIDS).map(Number);
  const maxPid = Math.max(...pids);
  if (base > maxPid) return null;
  let bits = 0;
  for (const pid of pids) if (pid > base && pid <= base + 0x20) bits |= 1 << (32 - (pid - base));
  if (maxPid > base + 0x20) bits |= 1; // soporta el siguiente bloque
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

/** Formato del ELM327 con ATH0/ATS0: una línea si cabe en una trama CAN (≤7 bytes); si no, ISO-TP "LLL\r0:…\r1:…". */
export function formatResponse(bytes: number[]): string {
  if (bytes.length <= 7) return hex(bytes);
  const lines = [bytes.length.toString(16).toUpperCase().padStart(3, '0'), `0:${hex(bytes.slice(0, 6))}`];
  for (let i = 6, n = 1; i < bytes.length; i += 7, n++) lines.push(`${(n % 16).toString(16).toUpperCase()}:${hex(bytes.slice(i, i + 7))}`);
  return lines.join('\r');
}

/** P1-1: CAN-ID de respuesta de cada ECU simulada. */
export const ENGINE_ECU = '7E8';
export const TCM_ECU = '7E9';
/** PIDs de modo 01 que declara la ECU del cambio (además del bitmap 00). */
const TCM_PIDS: Readonly<Record<number, PidEncoder>> = { 0x0d: (s) => [u8(s.speedKmh)] };

/**
 * P1-1: formato con ATH1/ATS0 — cada trama CAN con su CAN-ID y PCI ISO-TP visibles,
 * rellenada a 8 bytes con 0xAA como hacen las ECU reales.
 */
export function formatResponseWithHeaders(canId: string, bytes: number[]): string {
  const pad = (b: number[]): number[] => [...b, ...Array(Math.max(0, 8 - b.length)).fill(0xaa)];
  if (bytes.length <= 7) return canId + hex(pad([bytes.length, ...bytes]));
  const lines = [canId + hex([0x10 | (bytes.length >> 8), bytes.length & 0xff, ...bytes.slice(0, 6)])];
  for (let i = 6, n = 1; i < bytes.length; i += 7, n++) lines.push(canId + hex(pad([0x20 | (n % 16), ...bytes.slice(i, i + 7)])));
  return lines.join('\r');
}

export interface SimulatedEcuOptions {
  readonly now?: () => number;
  /** Latencia simulada por petición (ms). 0 en tests. */
  readonly latencyMs?: number;
  /** Auditoría C1: la ECU rechaza la sesión extendida (10 03 → 7F 10 12), como muchos coches no VAG. */
  readonly rejectExtendedSession?: boolean;
}

export class SimulatedEcuPipe implements BleBytePipe {
  private opened = false;
  private startedAt = 0;
  private readonly scenario: Scenario;
  private readonly now: () => number;
  private readonly latencyMs: number;
  private readonly rejectExtendedSession: boolean;
  private readonly disconnectListeners = new Set<(error: Error) => void>();
  /** P1-1: estado del adaptador simulado (ATH1 / ATSH). */
  private headersOn = false;
  private header = '7DF';
  /** Peticiones recibidas (comando ASCII normalizado), para tests. */
  readonly requests: string[] = [];

  constructor(scenarioId: ScenarioId, options: SimulatedEcuOptions = {}) {
    this.scenario = SCENARIOS[scenarioId];
    this.now = options.now ?? Date.now;
    this.latencyMs = options.latencyMs ?? 30;
    this.rejectExtendedSession = options.rejectExtendedSession ?? false;
  }

  onDisconnected(listener: (error: Error) => void): () => void {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  /** Auditoría C2: simula un corte BLE (adaptador desenchufado). La petición en vuelo falla con ConnectionError. */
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

  /** Estado actual (para la UI del simulador y para tests). */
  state(): VehicleState {
    return vehicleStateAt(this.now() - this.startedAt, this.scenario);
  }

  /**
   * P1-1: respuesta según la cabecera vigente. 7DF (broadcast) → contestan todas las ECU
   * que tengan algo que decir; 7E0 → solo el motor; 7E1 → solo el cambio. Con ATH0 las
   * respuestas salen una tras otra sin CAN-ID (como un ELM327 real).
   */
  private reply(cmd: string): string {
    if (cmd === 'ATZ') {
      this.headersOn = false;
      this.header = '7DF';
    }
    if (cmd === 'ATH1' || cmd === 'ATH0') this.headersOn = cmd === 'ATH1';
    if (/^ATSH[0-9A-F]{3}$/.test(cmd)) this.header = cmd.slice(4);
    if (cmd.startsWith('AT') || !/^[0-9A-F]+$/.test(cmd) || cmd.length % 2 !== 0) return this.engineReply(cmd) as string;
    if (this.scenario.ecuOff) return 'UNABLE TO CONNECT'; // ELM327 con ATSP0 sin ninguna ECU que conteste
    const bytes = cmd.match(/../g)!.map((b) => parseInt(b, 16));
    const answers: Array<[string, number[]]> = [];
    if (this.header === '7DF' || this.header === '7E0') {
      const engine = this.engineReply(cmd);
      if (Array.isArray(engine)) answers.push([ENGINE_ECU, engine]);
    }
    if (this.scenario.tcm && (this.header === '7DF' || this.header === '7E1')) {
      const tcm = this.tcmReply(bytes);
      if (tcm) answers.push([TCM_ECU, tcm]);
    }
    if (answers.length === 0) return 'NO DATA';
    return answers.map(([id, b]) => (this.headersOn ? formatResponseWithHeaders(id, b) : formatResponse(b))).join('\r');
  }

  /** ECU del cambio: bitmap 01 00 (solo PID 0D), velocidad, y sus DTC en 03/07. Nada de UDS. */
  private tcmReply(bytes: number[]): number[] | null {
    const [mode, pid] = bytes;
    const sc = this.scenario;
    if (mode === 0x01 && pid === 0x00) return [0x41, 0x00, 0x00, 0x08, 0x00, 0x00];
    if (mode === 0x01 && TCM_PIDS[pid]) return [0x41, pid, ...TCM_PIDS[pid](this.state(), sc)];
    if (mode === 0x03) return [0x43, sc.tcmStoredDtcs.length, ...sc.tcmStoredDtcs.flatMap(encodeDtc)];
    if (mode === 0x07) return [0x47, 0x00];
    return null;
  }

  /** ECU de motor: string = respuesta literal (AT, error); number[] = bytes de la respuesta. */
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
        return this.mode01(pid);
      case 0x02:
        return this.mode02(pid);
      case 0x03:
        return [0x43, sc.storedDtcs.length, ...sc.storedDtcs.flatMap(encodeDtc)];
      case 0x07:
        return [0x47, sc.pendingDtcs.length, ...sc.pendingDtcs.flatMap(encodeDtc)];
      case 0x09:
        if (pid === 0x00) return [0x49, 0x00, 0x40, 0x00, 0x00, 0x00]; // solo PID 02 (VIN)
        if (pid === 0x02) return [0x49, 0x02, 0x01, ...Buffer.from(SIM_VIN, 'ascii')];
        return 'NO DATA';
      case 0x10:
        if (pid === 0x03 && this.rejectExtendedSession) return [0x7f, 0x10, 0x12]; // subFunctionNotSupported
        return [0x50, pid ?? 0x03, 0x00, 0x32, 0x01, 0xf4]; // DiagnosticSessionControl positivo
      case 0x3e:
        return [0x7e, 0x00]; // TesterPresent positivo
      case 0x22:
        return [0x7f, 0x22, 0x31]; // DIDs de fabricante: requestOutOfRange (el simulador no los modela)
      default:
        return 'NO DATA';
    }
  }

  private mode01(pid: number): string | number[] {
    if (pid % 0x20 === 0) {
      const bitmap = supportBitmap(pid);
      return bitmap ? [0x41, pid, ...bitmap] : 'NO DATA';
    }
    const enc = PIDS[pid];
    if (!enc) return 'NO DATA';
    const s = this.state();
    // Con el motor parado la ECU sigue respondiendo (contacto puesto), como en el coche real.
    return [0x41, pid, ...enc(s, this.scenario)];
  }

  /** Freeze frame 0: valores congelados en el momento de la primera DTC confirmada (motor caliente, 2.400 rpm). */
  private mode02(pid: number): string | number[] {
    const first = this.scenario.storedDtcs[0];
    if (!first) return pid === 0x02 ? [0x42, 0x02, 0x00, 0x00, 0x00] : 'NO DATA';
    if (pid === 0x02) return [0x42, 0x02, 0x00, ...encodeDtc(first)];
    const enc = PIDS[pid];
    if (!enc || pid === 0x01) return 'NO DATA';
    const frozen = vehicleStateAt(5_000 + 300_000 + 47_000, this.scenario); // en crucero, ya caliente
    return [0x42, pid, 0x00, ...enc(frozen, this.scenario)];
  }
}
