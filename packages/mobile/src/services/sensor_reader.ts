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
import { correctionFor } from '@/infrastructure/sensor_corrections';
import { applyCorrection } from '@/core/value_objects/sensor_correction';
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
import {
  MAX_DIDS_PER_REQUEST,
  MAX_PIDS_PER_REQUEST,
  buildMultiDidRequest,
  buildMultiPidRequest,
  expectedFrames,
  multiDidReplyLength,
  multiPidReplyLength,
  parseMultiDidResponse,
  parseMultiPidResponse
} from '@/infrastructure/multi_read_codec';
import { probeLinkTuning, type LinkTuning } from '@/infrastructure/link_tuning';
import type { SendOptions } from '@/infrastructure/ble/elm327_device_connector';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { logDecision } from '@/lib/logger';
import { recordBusRequest, recordSignal, setThroughputLinkDescriber } from '@/services/throughput_log';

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
export type TransportPriority = 'alert' | 'interactive' | 'live' | 'background';
/** SPEC 0071: `background` (the DID sweep) only gets the bus when nothing else is queued. */
const PRIORITY_RANK: Readonly<Record<TransportPriority, number>> = { alert: 0, interactive: 1, live: 2, background: 3 };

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
/** SPEC 0071 RF4: when an operation other than `background` last ended (0 = never). */
let lastForegroundOpAt = 0;

/** SPEC 0071 RF4: another feature (poller, screen, trip) used the bus within `windowMs`. */
export function foregroundBusWithin(windowMs: number, now: number = Date.now()): boolean {
  return pendingForeground() || (lastForegroundOpAt > 0 && now - lastForegroundOpAt < windowMs);
}

function pendingForeground(): boolean {
  return pendingOps.some((p) => p.rank < PRIORITY_RANK.background);
}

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
          if (entry.rank < PRIORITY_RANK.background) lastForegroundOpAt = Date.now();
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
/** Sessions whose engine answered at least once (a reading, or the 01 00 of `engineAnswers`). */
const engineAliveSessions = new WeakSet<VgateStack>();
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

/** Bus requests of one batch (SPEC 0070 RF4: the trip meter counts requests and signals). */
interface RequestCounter {
  requests: number;
}

/** SPEC 0070 RF6: one transport op = one bus request, timed inside the queue for the throughput log. */
function busOp<T>(op: () => Promise<T>, counter?: RequestCounter): Promise<T> {
  return enqueueTransportOp(async () => {
    const started = Date.now();
    if (counter) counter.requests++;
    try {
      return await op();
    } finally {
      recordBusRequest(Date.now() - started);
    }
  });
}

/**
 * SPEC 0070 RF1: payload length of each code as this session's ECU answered it (`refKey` → bytes).
 * Packing and the count hint use only these: the catalog decode may use fewer bytes than the PID
 * carries (PID 24 decodes 2 of its 4), and a code that never answered is never packed.
 */
const lengthsBySession = new WeakMap<VgateStack, Map<string, number>>();

function learnedLength(session: VgateStack, key: string): number | undefined {
  return lengthsBySession.get(session)?.get(key);
}

/** SPEC 0070 RF3: link tuning per connection (probed lazily before the first batch). */
interface TuningState {
  tuning: LinkTuning | null;
  pending: Promise<void> | null;
  retryAt: number;
}
const tuningBySession = new WeakMap<VgateStack, TuningState>();
/** After an inconclusive probe (engine silent) wait this long before probing again. */
export const TUNING_RETRY_MS = 30_000;

/** The tuning of `session`, or null while it was not probed (singles then behave as before 0070). */
export function linkTuningOf(session: VgateStack | null = useDeviceStore.getState().activeSession): LinkTuning | null {
  return session ? tuningBySession.get(session)?.tuning ?? null : null;
}

/** PIDs one mode 01 request of the active session carries (1 = no multi-PID). Used by the trip scheduler. */
export function currentPidPackSize(): number {
  return linkTuningOf()?.multiPid ? MAX_PIDS_PER_REQUEST : 1;
}

setThroughputLinkDescriber(() => linkTuningOf());

async function ensureLinkTuning(session: VgateStack): Promise<LinkTuning | null> {
  let state = tuningBySession.get(session);
  if (!state) {
    state = { tuning: null, pending: null, retryAt: 0 };
    tuningBySession.set(session, state);
  }
  const st = state;
  if (st.tuning) return st.tuning;
  if (!st.pending) {
    if (Date.now() < st.retryAt) return null;
    st.pending = probeLinkTuning((data, options) => busOp(() => session.connector.sendAllEcu(data, undefined, options)))
      .then((result) => {
        if (result) st.tuning = result;
        else st.retryAt = Date.now() + TUNING_RETRY_MS;
      })
      .catch((error: unknown) => {
        st.retryAt = Date.now() + TUNING_RETRY_MS;
        logWarn('sensor_reader', 'link tuning probe failed', errorMeta(error));
      })
      .finally(() => {
        st.pending = null;
      });
  }
  await st.pending;
  return st.tuning;
}

/** «Name: message», for the note kept with a lever that went off. */
const describe = (error: unknown): string => {
  const { error: name, errorMessage } = errorMeta(error);
  return `${name}: ${errorMessage}`;
};

type Lever = 'multiPid' | 'multiDid';

/**
 * SPEC 0084: what packed requests of this connection taught us. One untrusted reply no longer turns
 * packing off: after two in a row a code is packed in groups half as big, down to alone, which
 * isolates the culprit while the others stay packed.
 */
interface PackHistory {
  /** Consecutive untrusted replies per lever; a trusted one resets it. */
  readonly failuresInARow: Record<Lever, number>;
  /** The lever returned two or more codes in one reply at least once: the link does pack. */
  readonly worked: Record<Lever, boolean>;
  readonly codes: Map<string, { strikes: number; limit: number }>;
}
const packHistoryBySession = new WeakMap<VgateStack, PackHistory>();
/** Untrusted replies in a row to the same code before its group shrinks. */
export const PACK_STRIKES = 2;
/** Untrusted replies in a row of one lever that turn it off for the connection. */
export const PACK_MAX_FAILURES = 8;

function packHistory(session: VgateStack): PackHistory {
  let h = packHistoryBySession.get(session);
  if (!h) {
    h = { failuresInARow: { multiPid: 0, multiDid: 0 }, worked: { multiPid: false, multiDid: false }, codes: new Map() };
    packHistoryBySession.set(session, h);
  }
  return h;
}

/** Largest group `key` may be packed in (1 = read alone). */
function packLimit(session: VgateStack, key: string, max: number): number {
  return Math.min(max, packHistoryBySession.get(session)?.codes.get(key)?.limit ?? max);
}

/** A packed request of `size` codes went wrong for `keys`: a strike each, and smaller groups after PACK_STRIKES. */
function strike(session: VgateStack, keys: readonly string[], size: number): void {
  const { codes } = packHistory(session);
  for (const key of keys) {
    const c = codes.get(key) ?? { strikes: 0, limit: MAX_PIDS_PER_REQUEST };
    c.strikes++;
    if (c.strikes >= PACK_STRIKES) {
      c.strikes = 0;
      c.limit = Math.max(1, size > 1 ? Math.ceil(size / 2) : 1);
      logDecision('link_tuning', { rule: 'pack_limit', measured: key, threshold: `${PACK_STRIKES} untrusted replies`, result: String(c.limit) });
    }
    codes.set(key, c);
  }
}

/** Disables one packing lever for the rest of the connection (RF4), logged as a decision. */
function disablePacking(session: VgateStack, lever: Lever, why: string): void {
  const st = tuningBySession.get(session);
  if (!st?.tuning || st.tuning[lever] === false) return;
  st.tuning = { ...st.tuning, [lever]: false, [`${lever}Note`]: why };
  logDecision('link_tuning', { rule: lever === 'multiPid' ? 'multi_pid' : 'multi_did', measured: why, threshold: 'every packed code answered', result: 'off' });
}

function enablePacking(session: VgateStack, lever: 'multiDid'): void {
  const st = tuningBySession.get(session);
  if (!st?.tuning || st.tuning[lever] !== null) return;
  st.tuning = { ...st.tuning, [lever]: true };
  logDecision('link_tuning', { rule: 'multi_did', measured: true, threshold: 'every packed code answered', result: 'on' });
}

/** Frames to announce to the adapter so it does not wait out its timeout; undefined = unknown or over one hex digit. */
function countHint(tuning: LinkTuning, replyLength: number | null): number | undefined {
  if (!tuning.countHint || replyLength === null) return undefined;
  const frames = expectedFrames(replyLength);
  return frames <= 15 ? frames : undefined;
}

/**
 * OBD requester for reads outside the poller (alert monitor): on a tuned link, mode 01 goes to the
 * engine's own header expecting one frame (single PIDs only), instead of a functional request the
 * adapter has to wait out.
 */
export function engineObdRequester(session: VgateStack): { sendAll(request: Buffer): Promise<Buffer[]> } {
  return {
    sendAll: async (request) => {
      const tuning = linkTuningOf(session);
      return tuning?.physicalObd ? [await sendEngine(session, request, engineOptions(tuning, 2, true))] : session.connector.sendAll(request);
    }
  };
}

/** Physical header + count hint for an engine request whose reply length is known (RF2). */
function engineOptions(tuning: LinkTuning | null, replyLength: number | null, obd: boolean): SendOptions {
  if (!tuning?.physicalObd) return {};
  const responses = countHint(tuning, replyLength);
  return obd ? { physical: true, responses } : { responses };
}

/** Engine request; without tuning options exactly the pre-0070 call `send(request)`. */
function sendEngine(session: VgateStack, request: Buffer, options: SendOptions): Promise<Buffer> {
  return options.physical === undefined && options.responses === undefined
    ? session.connector.send(request)
    : session.connector.send(request, undefined, options);
}

async function readPidBytes(session: VgateStack, code: string, counter?: RequestCounter): Promise<Buffer> {
  const pid = parseInt(code, 16);
  const len = learnedLength(session, refKey({ kind: 'PID', code }));
  const options = engineOptions(linkTuningOf(session), len === undefined ? null : 2 + len, true);
  const resp = await busOp(() => sendEngine(session, buildMode01Request(pid), options), counter);
  return parseMode01Response(resp, pid);
}

async function readDidBytes(session: VgateStack, code: string, odxId: string | undefined, ecu: string, counter?: RequestCounter): Promise<Buffer> {
  if (odxId !== undefined) {
    return busOp(() => session.handler.readDataByIdentifier(odxId), counter);
  }
  // SPEC 0057: like the odxId path, the first DID of an ECU opens its extended session
  // (default session if rejected). Its own mutex operation, never nested in the read.
  // SPEC 0062: gateway units are read in their default session (as OBDb reads them): no 10 03 and no
  // keep-alive timer per unit, which would switch the adapter's header outside the polling cycle.
  if (!isGatewayUnit(ecu)) {
    const handler = handlerFor(session, ecu, KEEP_ALIVE_RUNNER);
    if (handler.sessionState() === 'none') await busOp(() => handler.ensureSession(), counter);
  }
  const [hi, lo] = didToBytes(code);
  const request = buildUdsReadRequest(hi, lo);
  if (ecu === ENGINE_ECU_ADDRESS) {
    // SPEC 0070: an engine DID of known length gets the count hint (physical addressing is already the default for UDS).
    const len = learnedLength(session, refKey({ kind: 'DID', code }));
    const options = engineOptions(linkTuningOf(session), len === undefined ? null : 3 + len, false);
    const resp = await busOp(() => sendEngine(session, request, options), counter);
    return parseUdsReadResponse(resp, hi, lo);
  }
  // One responder (the receive filter is on this unit), so the frame count of its last answer applies.
  const tuning = linkTuningOf(session);
  const len = learnedLength(session, refKey({ kind: 'DID', code, ecu }));
  const responses = tuning && len !== undefined ? countHint(tuning, 3 + len) : undefined;
  const target = targetedConnector(session, ecu);
  const resp = await busOp(() => (responses === undefined ? target.send(request) : session.connector.send(request, ecu, { responses })), counter);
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
  return sampled(ref, Date.now(), () => readCodeUnsampled(ref));
}

/** Every outcome feeds the bundle's readings windows and the read taps (SPEC 0064 RF5, 0069 RF1). */
async function sampled(ref: CodeRef, started: number, run: () => Promise<Fetched>): Promise<SensorReadingResponseDTO> {
  const key = sampleKey(ref);
  try {
    const { dto, data } = await run();
    const latencyMs = Date.now() - started;
    sampleReading(key, { ok: true, value: dto.value, unit: dto.unit, latencyMs });
    emitTap(key, { ok: true, raw: data, latencyMs });
    recordSignal();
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

interface Fetched {
  readonly dto: SensorReadingResponseDTO;
  readonly data: Buffer;
}

interface Checked {
  readonly ref: CodeRef;
  readonly key: string;
  readonly def: ReturnType<ReturnType<typeof catalogIndex>['get']>;
}

/** Validation and the per-session flags; throws without touching the bus (unsupported, ECU silent). */
function precheck(session: VgateStack, ref: CodeRef): Checked {
  assertValidCode(ref);
  const key = refKey(ref);
  // SPEC 0062 RF1: the key carries the unit ('DID:2203@714'), so only an entry of that same unit matches.
  const def = catalogIndex().get(key);
  if (unsupportedBySession.get(session)?.has(key)) throw new CodeNotSupportedError(key);
  const lastProbe = silentProbeBySession.get(session);
  if (lastProbe !== undefined) {
    if (Date.now() - lastProbe < ECU_SILENT_PROBE_MS) throw new EcuSilentError();
    silentProbeBySession.set(session, Date.now()); // this read is the probe
  }
  return { ref, key, def };
}

/**
 * Asks the engine for 01 00, which every OBD ECU supports: any answer means the ignition is on.
 * @throws ConnectionError when the link is lost.
 */
async function engineAnswers(session: VgateStack, counter?: RequestCounter): Promise<boolean> {
  try {
    await busOp(() => session.connector.send(buildMode01Request(0x00)), counter);
    return true;
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    return false;
  }
}

/**
 * NO DATA from the engine: is it off, or does it just lack this code? A code that answered before says
 * «off». With no engine answer yet in the session (reconnected with the ignition off) 01 00 decides;
 * otherwise every code read meanwhile would stay «unsupported» until the next connection.
 */
async function engineIsSilent(session: VgateStack, key: string, counter?: RequestCounter): Promise<boolean> {
  if (answeredBySession.get(session)?.has(key)) return true;
  if (engineAliveSessions.has(session)) return silentProbeBySession.has(session);
  if (!(await engineAnswers(session, counter))) return true;
  engineAliveSessions.add(session);
  setEcuSilent(session, false, key);
  return false;
}

/** A failed read: ECU silent / unsupported flags and the log line; returns the error to throw. */
async function failed(session: VgateStack, { ref, key, def }: Checked, error: unknown, counter?: RequestCounter): Promise<unknown> {
  // SPEC 0062: only the engine going quiet means «ignition off»; a gateway unit that stops answering
  // (asleep, gateway busy) fails that read alone and never pauses the rest of the telemetry.
  if (isNoData(error) && isEngine(ref) && (await engineIsSilent(session, key, counter))) {
    // Or the adapter is addressing another unit: the next probe sets its header and filter again.
    session.connector.invalidateAdapterState();
    setEcuSilent(session, true, key); // ignition off, not «unsupported»
    return new EcuSilentError();
  }
  // SPEC 0062: an answer the adapter cannot carry (multi-frame without flow control) will not change
  // during this connection either: flag it like an unsupported code instead of retrying every poll.
  if (isUnsupportedResponse(error) || error instanceof AdapterUnsupportedError) {
    const set = unsupportedBySession.get(session) ?? new Set<string>();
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
  return error;
}

/** Bytes arrived: answered/length bookkeeping, ECU answering again, catalog decode. */
function fetched(session: VgateStack, { ref, key, def }: Checked, data: Buffer): Fetched {
  if (isEngine(ref)) engineAliveSessions.add(session);
  const answered = answeredBySession.get(session) ?? new Set<string>();
  answered.add(key);
  answeredBySession.set(session, answered);
  const lengths = lengthsBySession.get(session) ?? new Map<string, number>();
  lengths.set(key, data.length);
  lengthsBySession.set(session, lengths);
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
  return { dto: correctedDto(key, { did: def.odxId ?? key, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range }), data };
}

/**
 * SPEC 0079: the single application point of per-vehicle corrections (right after the catalog
 * decode, so live, detail, traffic light, alerts and history see the same value). The original
 * stays in `originalValue`; `withinRange` is recomputed for the corrected value.
 */
function correctedDto(key: string, dto: SensorReadingResponseDTO): SensorReadingResponseDTO {
  const correction = correctionFor(key);
  if (!correction) return dto;
  const value = applyCorrection(dto.value, correction);
  return { ...dto, value, originalValue: dto.value, withinRange: value >= dto.range[0] && value <= dto.range[1] };
}

/** One code, one request, after its precheck. */
async function readChecked(session: VgateStack, checked: Checked, counter?: RequestCounter): Promise<Fetched> {
  const { ref, def } = checked;
  let data: Buffer;
  try {
    data =
      ref.kind === 'PID'
        ? await readPidBytes(session, ref.code, counter)
        : await readDidBytes(session, ref.code, def?.odxId, ref.ecu ?? ENGINE_ECU_ADDRESS, counter);
  } catch (error) {
    throw await failed(session, checked, error, counter);
  }
  return fetched(session, checked, data);
}

async function readCodeUnsampled(ref: CodeRef): Promise<Fetched> {
  const session = requireSession();
  return readChecked(session, precheck(session, ref));
}

/** SPEC 0070 RF4: one item of a batch read, in input order. */
export type BatchItem =
  | { readonly ref: string; readonly value: SensorReadingResponseDTO }
  | { readonly ref: string; readonly error: unknown };

export interface BatchRead {
  readonly items: BatchItem[];
  /** Requests that reached the bus (packed ones count once). */
  readonly requests: number;
}

const settle = async (ref: string, run: () => Promise<SensorReadingResponseDTO>): Promise<BatchItem> => {
  try {
    return { ref, value: await run() };
  } catch (error) {
    return { ref, error };
  }
};

/**
 * SPEC 0070 RF4 — reads `refs` (canonical or legacy) like readCodeByRef each, but packs engine PIDs
 * (up to 6 per mode 01 request) and engine raw DIDs (up to 3 per 0x22 request) that already answered
 * singly on this connection, when the link tuning allows it. Every item goes through the same
 * prechecks, readings sample and read tap as readCode; a packed reply that cannot be trusted falls
 * back to single reads (and may disable that packing for the connection). One transport op per
 * bus request. Never throws: failures are items.
 */
export async function readCodesByRef(refs: readonly string[], options: { shouldStop?: () => boolean } = {}): Promise<BatchRead> {
  const counter: RequestCounter = { requests: 0 };
  const session = useDeviceStore.getState().activeSession;
  const parsed = refs.map((r) => parseRefString(r) ?? legacyRef(r));
  // A ref listed twice is read once (a packed request with a PID twice gets it twice back: malformed).
  const firstIndex = refs.map((r) => refs.indexOf(r));
  const unique = refs.map((_, i) => i).filter((i) => firstIndex[i] === i);
  const tuning = session && unique.length >= 2 ? await ensureLinkTuning(session).catch(() => null) : null;
  const results = new Map<number, BatchItem>();
  const singles: number[] = [];
  const pids: number[] = [];
  const dids: number[] = [];
  for (const i of unique) {
    const ref = parsed[i];
    const packable = session !== null && tuning !== null && ref !== null && isEngine(ref) && learnedLength(session, refKey(ref)) !== undefined;
    if (packable && ref.kind === 'PID' && tuning.multiPid) pids.push(i);
    else if (
      packable &&
      ref.kind === 'DID' &&
      tuning.multiDid !== false &&
      catalogIndex().get(refKey(ref))?.odxId === undefined &&
      session.handler.sessionState() !== 'none' // a lost session is reopened by the single read's ensureSession
    )
      dids.push(i);
    else singles.push(i);
  }
  // Jobs in order of their first ref, so a batch keeps the caller's order as far as packing allows.
  const jobs: Array<{ first: number; run: () => Promise<void> }> = [];
  const chunk = (list: number[], size: number): number[][] => {
    // SPEC 0084: a group is never larger than the smallest limit of its members; codes with the same
    // limit go together, so one limited code does not shrink everybody's group.
    const byLimit = new Map<number, number[]>();
    for (const i of list) {
      const limit = packLimit(session as VgateStack, refKey(parsed[i] as CodeRef), size);
      byLimit.set(limit, [...(byLimit.get(limit) ?? []), i]);
    }
    const out: number[][] = [];
    for (const [limit, members] of byLimit) for (let i = 0; i < members.length; i += limit) out.push(members.slice(i, i + limit));
    return out;
  };
  for (const group of chunk(pids, MAX_PIDS_PER_REQUEST)) jobs.push({ first: group[0], run: () => readPack(session as VgateStack, 'PID', group, parsed, refs, results, counter) });
  for (const group of chunk(dids, MAX_DIDS_PER_REQUEST)) jobs.push({ first: group[0], run: () => readPack(session as VgateStack, 'DID', group, parsed, refs, results, counter) });
  for (const i of singles) {
    jobs.push({
      first: i,
      run: async () => {
        results.set(i, await settle(refs[i], () => (parsed[i] ? sampled(parsed[i] as CodeRef, Date.now(), () => readSingle(parsed[i] as CodeRef, counter)) : readCodeByRef(refs[i]))));
      }
    });
  }
  jobs.sort((a, b) => a.first - b.first);
  for (const job of jobs) {
    if (options.shouldStop?.()) break; // the caller went away (screen unmounted, trip stopped)
    await job.run();
  }
  return {
    items: refs.map((ref, i) => results.get(firstIndex[i]) ?? { ref, error: new BatchStoppedError() }),
    requests: counter.requests
  };
}

/** Item of a batch the caller stopped (`shouldStop`) before it was read. */
export class BatchStoppedError extends Error {
  constructor() {
    super('batch read stopped before this code');
    this.name = 'BatchStoppedError';
    Object.setPrototypeOf(this, BatchStoppedError.prototype);
  }
}

async function readSingle(ref: CodeRef, counter: RequestCounter): Promise<Fetched> {
  const session = requireSession();
  return readChecked(session, precheck(session, ref), counter);
}

/**
 * One packed request. Items whose precheck throws fail alone; with fewer than two left it is a single
 * read. Before any packed reply worked, one with only the first code, or NRC 0x13 to a packed DID
 * request, means the link does not pack: off for the connection. SPEC 0084: any other untrusted reply only counts against its
 * codes (`strike`), and PACK_MAX_FAILURES in a row turn the lever off. Codes missing from the reply
 * are read singly, with a strike each.
 */
async function readPack(
  session: VgateStack,
  kind: 'PID' | 'DID',
  group: readonly number[],
  parsed: ReadonlyArray<CodeRef | null>,
  refs: readonly string[],
  results: Map<number, BatchItem>,
  counter: RequestCounter
): Promise<void> {
  const started = Date.now();
  const checked = new Map<number, Checked>();
  for (const i of group) {
    const ref = parsed[i] as CodeRef;
    try {
      checked.set(i, precheck(session, ref));
    } catch (error) {
      results.set(i, await settle(refs[i], () => sampled(ref, started, () => Promise.reject(error))));
    }
  }
  const single = async (i: number): Promise<void> => {
    const c = checked.get(i) as Checked;
    results.set(i, await settle(refs[i], () => sampled(c.ref, Date.now(), () => readChecked(session, c, counter))));
  };
  /** After the packed request: checked again, so an ECU that just went silent stops the rest without touching the bus. */
  const fallback = async (i: number): Promise<void> => {
    const ref = (checked.get(i) as Checked).ref;
    results.set(i, await settle(refs[i], () => sampled(ref, Date.now(), () => readChecked(session, precheck(session, ref), counter))));
  };
  const live = [...checked.keys()];
  if (live.length < 2) {
    for (const i of live) await single(i);
    return;
  }
  const ids = live.map((i) => parseInt((parsed[i] as CodeRef).code, 16));
  const lengths = new Map<number, number>(live.map((i, n) => [ids[n], learnedLength(session, (checked.get(i) as Checked).key) as number]));
  const lengthOf = (id: number): number | undefined => lengths.get(id);
  const lever: Lever = kind === 'PID' ? 'multiPid' : 'multiDid';
  const history = packHistory(session);
  const keyOf = (i: number): string => (checked.get(i) as Checked).key;
  let parts: Map<number, Buffer>;
  try {
    const request = kind === 'PID' ? buildMultiPidRequest(ids) : buildMultiDidRequest(ids);
    const replyLength = kind === 'PID' ? multiPidReplyLength(ids, lengthOf) : multiDidReplyLength(ids, lengthOf);
    const options = engineOptions(linkTuningOf(session), replyLength, kind === 'PID');
    const resp = await busOp(() => sendEngine(session, request, options), counter);
    parts = kind === 'PID' ? parseMultiPidResponse(resp, ids, lengthOf) : parseMultiDidResponse(resp, ids, lengthOf);
  } catch (error) {
    if (error instanceof ConnectionError) {
      for (const i of live) results.set(i, await settle(refs[i], () => sampled((checked.get(i) as Checked).ref, started, () => Promise.reject(error))));
      return;
    }
    // NO DATA may be the ignition going off: the single reads decide (ECU silent logic). Anything else = untrusted packing.
    if (!isNoData(error)) {
      const why = error instanceof UDSNegativeResponseError ? `NRC 0x${error.errorCode.toString(16).toUpperCase()}` : describe(error);
      // NRC 0x13 (incorrect length) before any packed DID reply: this ECU takes one DID per request.
      const onlyOne = kind === 'DID' && !history.worked.multiDid && error instanceof UDSNegativeResponseError && error.errorCode === 0x13;
      strike(session, live.map(keyOf), live.length);
      if (++history.failuresInARow[lever] >= PACK_MAX_FAILURES || onlyOne) disablePacking(session, lever, why);
    }
    for (const i of live) await fallback(i);
    return;
  }
  if (parts.size >= 2) history.worked[lever] = true;
  if (parts.size === 1 && parts.has(ids[0]) && !history.worked[lever]) disablePacking(session, lever, 'only the first code answered');
  else {
    history.failuresInARow[lever] = 0;
    if (kind === 'DID' && parts.size === ids.length) enablePacking(session, 'multiDid');
    for (let n = 0; n < live.length; n++) {
      const c = history.codes.get(keyOf(live[n]));
      if (c && parts.has(ids[n])) c.strikes = 0;
    }
    strike(session, live.filter((_, n) => !parts.has(ids[n])).map(keyOf), 2); // left out twice in a row: read alone from then on
  }
  for (let n = 0; n < live.length; n++) {
    const i = live[n];
    const data = parts.get(ids[n]);
    const c = checked.get(i) as Checked;
    if (data === undefined) {
      await fallback(i); // answered singly before: let the single read decide (unsupported now, silent…)
      continue;
    }
    results.set(i, await settle(refs[i], () => sampled(c.ref, started, async () => fetched(session, c, data))));
  }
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
    const correction = correctionFor(key);
    return { name: def.name, value: correction ? applyCorrection(sv.value, correction) : sv.value, unit: sv.unit };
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
