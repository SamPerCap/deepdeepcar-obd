import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { useDeviceStore } from '@/store/device_store';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { catalogIndex, loadVagCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';
import {
  buildMode01Request,
  parseMode01Response,
  buildUdsReadRequest,
  parseUdsReadResponse,
  didToBytes
} from '@/infrastructure/raw_read_codec';

/** Error reconocible cuando no hay sesión UDS viva. Los consumidores lo mapean a "desconectado". */
export class NoActiveSessionError extends Error {
  constructor() {
    super('No hay sesión de conexión activa. Conecta un dispositivo antes de leer sensores.');
    this.name = 'NoActiveSessionError';
    Object.setPrototypeOf(this, NoActiveSessionError.prototype);
  }
}

/** Referencia genérica de código legible en vivo (RF3): PID Mode 01 o DID UDS. */
export interface CodeRef {
  readonly kind: CodeKind;
  readonly code: string;
}

/** Forma string canónica de un CodeRef: 'PID:0C' / 'DID:0093' (== sensorKey de 0032). */
export function refKey(ref: CodeRef): string {
  return sensorKey(ref.kind, ref.code);
}

const REF_STRING_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/** 'PID:0C'/'DID:0093' → CodeRef; cualquier otro string (p. ej. 'IDE00193' legado) → null. */
export function parseRefString(ref: string): CodeRef | null {
  const match = REF_STRING_PATTERN.exec(ref);
  if (!match) {
    return null;
  }
  const kind: CodeKind = match[1] === 'PID' ? 'PID' : 'DID';
  return { kind, code: match[2] };
}

/**
 * Mutex de transporte (SPEC 0033 §2): el pipe BLE solo admite UNA
 * writeAndRead en vuelo (react_native_ble_byte_pipe.ts:29,40) y el connector
 * no encola — dos send() solapados se corrompen mutuamente. TODA operación
 * de transporte de este módulo pasa por aquí, serializando también entre
 * hooks/pantallas montados a la vez. Un fallo no rompe la cadena.
 * Exportado (Review 0033) para que discovery_runner serialice también los
 * escáneres de discovery contra este mismo mutex — los escáneres no conocen
 * la cola (decisión DRY §0.6); discovery_runner envuelve lo que les inyecta.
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
 * Auditoría P1-4 — cola con prioridad: alertas (y TesterPresent) > interactivo (chequeos,
 * DTC, discovery) > en vivo (telemetría). FIFO dentro de cada nivel; una sola operación en
 * vuelo; la que ya corre nunca se interrumpe. Un fallo no rompe la cola.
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
    // Arranque diferido (microtarea), como la cola anterior: lo encolado en el mismo tick se ordena por prioridad.
    void Promise.resolve().then(pumpTransportQueue);
  });
}

/**
 * Auditoría P1-4 — tras un corte del enlace, las operaciones aún no iniciadas se rechazan
 * (apuntaban a la sesión muerta) en vez de quedar huérfanas; la que está en vuelo la rechaza el pipe.
 */
export function cancelPendingTransportOps(error: Error): void {
  const dropped = pendingOps.splice(0, pendingOps.length);
  for (const p of dropped) p.reject(error);
  if (dropped.length > 0) logWarn('sensor_reader', 'pending transport ops cancelled', { count: dropped.length, ...errorMeta(error) });
}

/**
 * Punto único de acceso al transporte para features nuevas (ARCHITECTURE_REVIEW P2, SPEC 0046):
 * toma la sesión activa y ejecuta `fn` DENTRO del mutex. Todo lo que hace `fn` sobre el stack
 * queda serializado con lecturas en vivo y discovery. No anidar: `fn` no debe llamar a
 * enqueueTransportOp/withTransport (deadlock: la cola espera a la operación que la contiene).
 * @throws NoActiveSessionError sin sesión.
 */
export function withTransport<T>(fn: (session: VgateStack) => Promise<T>, priority: TransportPriority = 'interactive'): Promise<T> {
  const session = requireSession();
  return enqueueTransportOp(() => fn(session), priority);
}

/** Traductor sobre TODO el catálogo 0032, claves sensorKey ('PID:0C', 'DID:0093'). */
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
 * Códigos que la ECU de esta sesión ha rechazado (NRC 0x31 «Request Out Of Range» o NO DATA).
 * Se recuerdan por sesión (WeakMap: al reconectar empieza limpio) y no se vuelven a pedir al bus.
 */
const unsupportedBySession = new WeakMap<VgateStack, Set<string>>();

/** El código no existe en esta centralita: no se vuelve a sondear hasta la próxima conexión. */
export class CodeNotSupportedError extends ProtocolError {
  constructor(key: string, cause?: unknown) {
    super(`La centralita no ofrece ${key}.`, cause);
    this.name = 'CodeNotSupportedError';
    Object.setPrototypeOf(this, CodeNotSupportedError.prototype);
  }
}

/** NRC 0x31 o NO DATA: respuestas definitivas de «este código no existe aquí». */
export function isUnsupportedResponse(error: unknown): boolean {
  if (error instanceof UDSNegativeResponseError) return error.errorCode === 0x31;
  return error instanceof Elm327Error && /NO DATA/i.test(error.message);
}

const PID_CODE_PATTERN = /^[0-9A-F]{2}$/;
const DID_CODE_PATTERN = /^[0-9A-F]{4}$/;

function assertValidCode(ref: CodeRef): void {
  const pattern = ref.kind === 'PID' ? PID_CODE_PATTERN : DID_CODE_PATTERN;
  if (!pattern.test(ref.code)) {
    throw new ProtocolError(`Invalid ${ref.kind} code "${ref.code}".`);
  }
}

async function readPidBytes(session: VgateStack, code: string): Promise<Buffer> {
  const pid = parseInt(code, 16);
  const resp = await enqueueTransportOp(() => session.connector.send(buildMode01Request(pid)));
  return parseMode01Response(resp, pid);
}

async function readDidBytes(session: VgateStack, code: string, odxId: string | undefined): Promise<Buffer> {
  if (odxId !== undefined) {
    return enqueueTransportOp(() => session.handler.readDataByIdentifier(odxId));
  }
  const [hi, lo] = didToBytes(code);
  const resp = await enqueueTransportOp(() => session.connector.send(buildUdsReadRequest(hi, lo)));
  return parseUdsReadResponse(resp, hi, lo);
}

/** DTO raw (RF4): payload hex + longitud, sin unidad ni rango — la UI (0034) decide cómo mostrarlo. */
function rawDto(did: string, data: Buffer): SensorReadingResponseDTO {
  return {
    did,
    value: data.length,
    unit: '',
    withinRange: true,
    range: [0, 0],
    // Bytes a mano: en Hermes `data` puede ser un Uint8Array y toString('hex') daría '0,7,10'.
    rawHex: Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  };
}

/**
 * Lee cualquier código identificado o SUPPORTED sobre la sesión activa (RF3):
 * PID → Mode 01 crudo (mismo camino que ObdPidScanner); DID de catálogo VAG →
 * UDSHandler vía odxId (equivalente byte a byte a readSensor, CA2); DID raw →
 * UDS 0x22 crudo. Decodifica por el catálogo 0032; sin entrada → DTO raw.
 * @throws NoActiveSessionError sin sesión; ProtocolError/Elm327Error/
 *   UDSNegativeResponseError/InvalidSensorDataError en respuestas malformadas.
 */
export async function readCode(ref: CodeRef): Promise<SensorReadingResponseDTO> {
  const session = requireSession();
  assertValidCode(ref);
  const key = refKey(ref);
  const def = catalogIndex().get(key);
  const unsupported = unsupportedBySession.get(session);
  if (unsupported?.has(key)) throw new CodeNotSupportedError(key);
  let data: Buffer;
  try {
    data =
      ref.kind === 'PID'
        ? await readPidBytes(session, ref.code)
        : await readDidBytes(session, ref.code, def?.odxId);
  } catch (error) {
    if (isUnsupportedResponse(error)) {
      const set = unsupported ?? new Set<string>();
      set.add(key);
      unsupportedBySession.set(session, set);
    }
    // SPEC 0054 RF4: el error sube igual; aquí solo queda el contexto de qué se leía.
    logWarn('sensor_reader', 'readCode failed', {
      kind: ref.kind,
      code: ref.code,
      mode: ref.kind === 'PID' ? '01' : def?.odxId ? 'UDS-odx' : '22',
      inCatalog: def !== undefined,
      ...errorMeta(error)
    });
    throw error;
  }
  if (!def) {
    return rawDto(key, data);
  }
  const sv = getCatalogTranslator().parse(key, data);
  return { did: def.odxId ?? key, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range };
}

/**
 * SPEC 0046: decodifica datos de un PID modo 01 ya leídos (p. ej. del freeze frame de modo 02, que
 * comparte formato) con el catálogo. null si el PID no está en catálogo o los datos no encajan.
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
 * Default del hook (RF5). Auditoría P1-9: un único camino de lectura — ref canónica → readCode;
 * odxId legado ('IDE00193', pins pre-0034) → su ref canónica del catálogo VAG → readCode.
 * @throws ProtocolError si la ref no es canónica ni un odxId conocido.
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
