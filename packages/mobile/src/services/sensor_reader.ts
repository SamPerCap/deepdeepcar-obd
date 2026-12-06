import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { useDeviceStore } from '@/store/device_store';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { catalogKey } from '@/core/value_objects/sensor_definition';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { failureReason, sampleReading } from '@/services/reading_sampler';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { catalogIndex, loadVagCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';
import { ENGINE_ECU_ADDRESS, isGatewayUnit } from '@/core/constants/ecu_names';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import type { TransportRunner } from '@/infrastructure/uds_handler';
import { handlerFor, targetedConnector } from '@/services/ecu_sessions';
import {
  buildMode01Request,
  parseMode01Response,
  buildUdsReadRequest,
  parseUdsReadResponse,
  didToBytes
} from '@/infrastructure/raw_read_codec';

/** Recognisable error when there is no live UDS session. Consumers map it to "disconnected". */
export class NoActiveSessionError extends Error {
  constructor() {
    super('No hay sesión de conexión activa. Conecta un dispositivo antes de leer sensores.');
    this.name = 'NoActiveSessionError';
    Object.setPrototypeOf(this, NoActiveSessionError.prototype);
  }
}

/** Generic reference of a code readable live (RF3): PID Mode 01 or UDS DID. */
export interface CodeRef {
  readonly kind: CodeKind;
  readonly code: string;
  /** SPEC 0057: physical address of the ECU that owns the code; omitted = engine (7E0). */
  readonly ecu?: string;
}

const isEngine = (ref: CodeRef): boolean => ref.ecu === undefined || ref.ecu === ENGINE_ECU_ADDRESS;

/**
 * Canonical string form of a CodeRef: 'PID:0C' / 'DID:0093' (== sensorKey of 0032);
 * SPEC 0057: another ECU's code carries its address, 'DID:0030@7E1'.
 */
export function refKey(ref: CodeRef): string {
  return catalogKey(ref.kind, ref.code, ref.ecu);
}

const REF_STRING_PATTERN = /^(PID|DID):([0-9A-F]+)(?:@([0-9A-F]{3}))?$/;

/** 'PID:0C'/'DID:0093'/'DID:0030@7E1' → CodeRef; any other string (e.g. legacy 'IDE00193') → null. */
export function parseRefString(ref: string): CodeRef | null {
  const match = REF_STRING_PATTERN.exec(ref);
  if (!match) {
    return null;
  }
  const kind: CodeKind = match[1] === 'PID' ? 'PID' : 'DID';
  return match[3] && match[3] !== ENGINE_ECU_ADDRESS ? { kind, code: match[2], ecu: match[3] } : { kind, code: match[2] };
}

/** TesterPresent of every ECU session: through the mutex, ahead of telemetry (P1-4). */
export const KEEP_ALIVE_RUNNER: TransportRunner = (op) => enqueueTransportOp(op, 'alert');

/**
 * Transport mutex (SPEC 0033 §2): the BLE pipe only admits ONE
 * writeAndRead in flight (react_native_ble_byte_pipe.ts:29,40) and the connector
 * does not queue — two overlapping send() corrupt each other. EVERY transport
 * operation of this module goes through here, also serialising between
 * hooks/screens mounted at the same time. A failure does not break the chain.
 * Exported (Review 0033) so discovery_runner also serialises the
 * discovery scanners against this same mutex — the scanners do not know
 * the queue (DRY decision §0.6); discovery_runner wraps what it injects into them.
 */
export type TransportPriority = 'alert' | 'interactive' | 'live';
const PRIORITY_RANK: Readonly<Record<TransportPriority, number>> = { alert: 0, interactive: 1, live: 2 };

interface PendingOp {
  readonly rank: number;
  readonly seq: number;
  readonly start: () => void;
  readonly reject: (error: unknown) => void;
}

/**
 * Audit P1-4 — priority queue: alerts (and TesterPresent) > interactive (checks,
 * DTC, discovery) > live (telemetry). FIFO within each level; a single operation in
 * flight; the one already running is never interrupted. A failure does not break the queue.
 */
const pendingOps: PendingOp[] = [];
let opRunning = false;
let opSeq = 0;

function pumpTransportQueue(): void {
  if (opRunning) return;
  const next = pendingOps.shift();
  if (!next) return;
  opRunning = true;
  next.start();
}

export function enqueueTransportOp<T>(op: () => Promise<T>, priority: TransportPriority = 'live'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const entry: PendingOp = {
      rank: PRIORITY_RANK[priority],
      seq: opSeq++,
      reject,
      start: () => {
        let result: Promise<T>;
        try {
          result = Promise.resolve(op());
        } catch (error) {
          result = Promise.reject(error);
        }
        result.then(resolve, reject).then(() => {
          opRunning = false;
          pumpTransportQueue();
        });
      }
    };
    let i = pendingOps.length;
    while (i > 0 && pendingOps[i - 1].rank > entry.rank) i--;
    pendingOps.splice(i, 0, entry);
    // Deferred start (microtask), like the previous queue: what is queued in the same tick is ordered by priority.
    void Promise.resolve().then(pumpTransportQueue);
  });
}

/**
 * Audit P1-4 — after a link drop, operations not yet started are rejected
 * (they targeted the dead session) instead of being orphaned; the one in flight is rejected by the pipe.
 */
export function cancelPendingTransportOps(error: Error): void {
  const dropped = pendingOps.splice(0, pendingOps.length);
  for (const p of dropped) p.reject(error);
  if (dropped.length > 0) logWarn('sensor_reader', 'pending transport ops cancelled', { count: dropped.length, ...errorMeta(error) });
}

/**
 * Single access point to the transport for new features (ARCHITECTURE_REVIEW P2, SPEC 0046):
 * takes the active session and runs `fn` INSIDE the mutex. Everything `fn` does on the stack
 * is serialised with live reads and discovery. Do not nest: `fn` must not call
 * enqueueTransportOp/withTransport (deadlock: the queue waits for the operation that contains it).
 * @throws NoActiveSessionError without a session.
 */
export function withTransport<T>(fn: (session: VgateStack) => Promise<T>, priority: TransportPriority = 'interactive'): Promise<T> {
  const session = requireSession();
  return enqueueTransportOp(() => fn(session), priority);
}

/** Translator over the WHOLE 0032 catalog, sensorKey keys ('PID:0C', 'DID:0093'). */
let catalogTranslator: ODXTranslator | null = null;
function getCatalogTranslator(): ODXTranslator {
  if (!catalogTranslator) {
    const formulas = new Map<string, ODXFormula>();
    catalogIndex().forEach((def, key) => {
      formulas.set(key, toOdxFormula(def));
    });
    catalogTranslator = new ODXTranslator(formulas);
  }
  return catalogTranslator;
}

function requireSession(): VgateStack {
  const session = useDeviceStore.getState().activeSession;
  if (!session) {
    throw new NoActiveSessionError();
  }
  return session;
}

/**
 * Codes that this session's ECU has rejected (NRC 0x31 «Request Out Of Range» or NO DATA).
 * They are remembered per session (WeakMap: on reconnect it starts clean) and are not requested from the bus again.
 */
const unsupportedBySession = new WeakMap<VgateStack, Set<string>>();

/** The code does not exist on this ECU: it is not probed again until the next connection. */
export class CodeNotSupportedError extends ProtocolError {
  constructor(key: string, cause?: unknown) {
    super(`La centralita no ofrece ${key}.`, cause);
    this.name = 'CodeNotSupportedError';
    Object.setPrototypeOf(this, CodeNotSupportedError.prototype);
  }
}

/** NRC 0x31 or NO DATA: definitive answers meaning «this code does not exist here». */
export function isUnsupportedResponse(error: unknown): boolean {
  if (error instanceof UDSNegativeResponseError) return error.errorCode === 0x31;
  return isNoData(error);
}

function isNoData(error: unknown): boolean {
  return error instanceof Elm327Error && /NO DATA/i.test(error.message);
}

/**
 * Ignition off (car bundle 2026-12-02): the adapter stays powered and linked,
 * but the ECU answers NO DATA to everything, including codes it answered a
 * moment ago. That is not «this code does not exist»: flagging them would leave
 * the whole session without data after the ignition comes back on. Instead the
 * session goes «ECU silent»: reads fail fast without touching the bus, and one
 * read every ECU_SILENT_PROBE_MS probes the bus; the first answer clears it.
 */
export const ECU_SILENT_PROBE_MS = 5000;

/** The ECU is not answering (ignition off); thrown without touching the bus between probes. */
export class EcuSilentError extends ProtocolError {
  constructor() {
    super('La centralita no responde (¿contacto quitado?).');
    this.name = 'EcuSilentError';
    Object.setPrototypeOf(this, EcuSilentError.prototype);
  }
}

/** Codes that answered at least once in this session. */
const answeredBySession = new WeakMap<VgateStack, Set<string>>();
/** Last bus probe while the session is «ECU silent»; absent = ECU answering. */
const silentProbeBySession = new WeakMap<VgateStack, number>();

function setEcuSilent(session: VgateStack, silent: boolean, key: string): void {
  if (silent === silentProbeBySession.has(session)) return;
  if (silent) {
    silentProbeBySession.set(session, Date.now());
    logInfo('sensor_reader', 'ECU silent (ignition off?); polling paused', { code: key });
  } else {
    silentProbeBySession.delete(session);
    logInfo('sensor_reader', 'ECU answering again; polling resumed', { code: key });
  }
  useDeviceStore.getState().setEcuSilent(silent);
}

const PID_CODE_PATTERN = /^[0-9A-F]{2}$/;
const DID_CODE_PATTERN = /^[0-9A-F]{4}$/;

function assertValidCode(ref: CodeRef): void {
  const pattern = ref.kind === 'PID' ? PID_CODE_PATTERN : DID_CODE_PATTERN;
  if (!pattern.test(ref.code)) {
    throw new ProtocolError(`Invalid ${ref.kind} code "${ref.code}".`);
  }
  // Mode 01 is broadcast (7DF): a PID has no ECU of its own to address.
  if (ref.kind === 'PID' && !isEngine(ref)) {
    throw new ProtocolError(`PID ${ref.code} cannot be addressed to ECU ${ref.ecu}.`);
  }
}

async function readPidBytes(session: VgateStack, code: string): Promise<Buffer> {
  const pid = parseInt(code, 16);
  const resp = await enqueueTransportOp(() => session.connector.send(buildMode01Request(pid)));
  return parseMode01Response(resp, pid);
}

async function readDidBytes(session: VgateStack, code: string, odxId: string | undefined, ecu: string): Promise<Buffer> {
  if (odxId !== undefined) {
    return enqueueTransportOp(() => session.handler.readDataByIdentifier(odxId));
  }
  // SPEC 0057: like the odxId path, the first DID of an ECU opens its extended session
  // (default session if rejected). Its own mutex operation, never nested in the read.
  // SPEC 0062: gateway units are read in their default session (as OBDb reads them): no 10 03 and no
  // keep-alive timer per unit, which would switch the adapter's header outside the polling cycle.
  if (!isGatewayUnit(ecu)) {
    const handler = handlerFor(session, ecu, KEEP_ALIVE_RUNNER);
    if (handler.sessionState() === 'none') await enqueueTransportOp(() => handler.ensureSession());
  }
  const [hi, lo] = didToBytes(code);
  const target = targetedConnector(session, ecu);
  const resp = await enqueueTransportOp(() => target.send(buildUdsReadRequest(hi, lo)));
  return parseUdsReadResponse(resp, hi, lo);
}

/** Raw DTO (RF4): hex payload + length, without unit or range — the UI (0034) decides how to show it. */
function rawDto(did: string, data: Buffer): SensorReadingResponseDTO {
  return {
    did,
    value: data.length,
    unit: '',
    withinRange: true,
    range: [0, 0],
    // Bytes by hand: in Hermes `data` may be a Uint8Array and toString('hex') would give '0,7,10'.
    rawHex: Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  };
}

/**
 * Reads any identified or SUPPORTED code over the active session (RF3):
 * PID → raw Mode 01 (same path as ObdPidScanner); VAG catalog DID →
 * UDSHandler via odxId (byte-for-byte equivalent to readSensor, CA2); raw DID →
 * raw UDS 0x22. Decodes by the 0032 catalog; without an entry → raw DTO.
 * @throws NoActiveSessionError without a session; ProtocolError/Elm327Error/
 *   UDSNegativeResponseError/InvalidSensorDataError on malformed responses.
 */
export async function readCode(ref: CodeRef): Promise<SensorReadingResponseDTO> {
  const started = Date.now();
  const key = sampleKey(ref);
  try {
    const { dto, data } = await readCodeUnsampled(ref);
    const latencyMs = Date.now() - started;
    sampleReading(key, { ok: true, value: dto.value, unit: dto.unit, latencyMs });
    emitTap(key, { ok: true, raw: data, latencyMs });
    return dto;
  } catch (error) {
    // SPEC 0064 RF5: every outcome feeds the readings windows of the bundle (not «no session»: nothing was asked).
    if (!(error instanceof NoActiveSessionError)) {
      const latencyMs = Date.now() - started;
      const reason = failureReason(error);
      sampleReading(key, { ok: false, reason, latencyMs });
      emitTap(key, { ok: false, reason, latencyMs, error, rawHex: error instanceof DecodeFailedError ? error.rawHex : undefined });
    }
    throw error instanceof DecodeFailedError ? error.cause : error;
  }
}

/**
 * SPEC 0069 RF1 — outcome of every readCode, raw bytes included, for the trip logger. One tap
 * sees the trip loop's reads and the widgets' reads alike (they share this single read path).
 */
export type ReadTapOutcome =
  | { readonly ok: true; readonly raw: ArrayLike<number>; readonly latencyMs: number }
  | { readonly ok: false; readonly reason: string; readonly latencyMs: number; readonly error: unknown; readonly rawHex?: string };
export type ReadTap = (key: string, outcome: ReadTapOutcome) => void;

const readTaps = new Set<ReadTap>();

/** Registers a tap; returns its removal. A throwing tap never breaks a read. */
export function addReadTap(tap: ReadTap): () => void {
  readTaps.add(tap);
  return () => {
    readTaps.delete(tap);
  };
}

function emitTap(key: string, outcome: ReadTapOutcome): void {
  for (const tap of readTaps) {
    try {
      tap(key, outcome);
    } catch {
      /* observability never breaks a read */
    }
  }
}

/** The bytes arrived but the catalog formula rejected them: the tap gets the raw hex, callers the original error. */
class DecodeFailedError extends Error {
  constructor(readonly rawHex: string, readonly cause: unknown) {
    super('decode failed');
    this.name = cause instanceof Error ? cause.name : 'DecodeFailedError';
  }
}

/** refKey that never throws (an invalid ref must keep its own error). */
function sampleKey(ref: CodeRef): string {
  try {
    return refKey(ref);
  } catch {
    return `${String(ref.kind)}:${String(ref.code)}`;
  }
}

async function readCodeUnsampled(ref: CodeRef): Promise<{ dto: SensorReadingResponseDTO; data: Buffer }> {
  const session = requireSession();
  assertValidCode(ref);
  const key = refKey(ref);
  // SPEC 0062 RF1: the key carries the unit ('DID:2203@714'), so only an entry of that same unit matches.
  const def = catalogIndex().get(key);
  const unsupported = unsupportedBySession.get(session);
  if (unsupported?.has(key)) throw new CodeNotSupportedError(key);
  const lastProbe = silentProbeBySession.get(session);
  if (lastProbe !== undefined) {
    if (Date.now() - lastProbe < ECU_SILENT_PROBE_MS) throw new EcuSilentError();
    silentProbeBySession.set(session, Date.now()); // this read is the probe
  }
  let data: Buffer;
  try {
    data =
      ref.kind === 'PID'
        ? await readPidBytes(session, ref.code)
        : await readDidBytes(session, ref.code, def?.odxId, ref.ecu ?? ENGINE_ECU_ADDRESS);
  } catch (error) {
    const answered = answeredBySession.get(session);
    // SPEC 0062: only the engine going quiet means «ignition off»; a gateway unit that stops answering
    // (asleep, gateway busy) fails that read alone and never pauses the rest of the telemetry.
    if (isNoData(error) && isEngine(ref) && (silentProbeBySession.has(session) || answered?.has(key))) {
      setEcuSilent(session, true, key); // a known code went silent: ignition off, not «unsupported»
      throw new EcuSilentError();
    }
    // SPEC 0062: an answer the adapter cannot carry (multi-frame without flow control) will not change
    // during this connection either: flag it like an unsupported code instead of retrying every poll.
    if (isUnsupportedResponse(error) || error instanceof AdapterUnsupportedError) {
      const set = unsupported ?? new Set<string>();
      set.add(key);
      unsupportedBySession.set(session, set);
    }
    // SPEC 0054 RF4: the error propagates anyway; only the context of what was being read stays here.
    logWarn('sensor_reader', 'readCode failed', {
      kind: ref.kind,
      code: ref.code,
      ecu: ref.ecu ?? ENGINE_ECU_ADDRESS,
      mode: ref.kind === 'PID' ? '01' : def?.odxId ? 'UDS-odx' : '22',
      inCatalog: def !== undefined,
      ...errorMeta(error)
    });
    throw error;
  }
  const answered = answeredBySession.get(session) ?? new Set<string>();
  answered.add(key);
  answeredBySession.set(session, answered);
  setEcuSilent(session, false, key);
  if (!def) {
    return { dto: rawDto(key, data), data };
  }
  let sv: ReturnType<ODXTranslator['parse']>;
  try {
    sv = getCatalogTranslator().parse(key, data);
  } catch (error) {
    throw new DecodeFailedError(rawDto(key, data).rawHex ?? '', error);
  }
  return { dto: { did: def.odxId ?? key, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range }, data };
}

/**
 * SPEC 0046: decodes data of an already-read mode 01 PID (e.g. from the mode 02 freeze frame, which
 * shares the format) with the catalog. null if the PID is not in the catalog or the data do not fit.
 */
export function decodePidData(code: string, data: Buffer): { name: string; value: number; unit: string } | null {
  const key = refKey({ kind: 'PID', code });
  const def = catalogIndex().get(key);
  if (!def) return null;
  try {
    const sv = getCatalogTranslator().parse(key, data);
    return { name: def.name, value: sv.value, unit: sv.unit };
  } catch {
    return null;
  }
}

/**
 * Hook default (RF5). Audit P1-9: a single read path — canonical ref → readCode;
 * legacy odxId ('IDE00193', pre-0034 pins) → its canonical ref of the VAG catalog → readCode.
 * @throws ProtocolError if the ref is neither canonical nor a known odxId.
 */
export async function readCodeByRef(ref: string): Promise<SensorReadingResponseDTO> {
  const parsed = parseRefString(ref) ?? legacyRef(ref);
  if (!parsed) {
    requireSession();
    throw new ProtocolError(`Unknown sensor ref "${ref}".`);
  }
  return readCode(parsed);
}

function legacyRef(odxId: string): CodeRef | null {
  const def = loadVagCatalog().find((d) => d.odxId === odxId);
  return def ? { kind: def.kind, code: def.code } : null;
}
