import { ConnectionError } from '@/core/exceptions/connection_error';
import type { EcuMessage } from '@/infrastructure/ble/elm327_codec';
import type { SendOptions } from '@/infrastructure/ble/elm327_device_connector';
import { buildMultiPidRequest, expectedFrames, multiPidReplyLength, parseMultiPidResponse } from '@/infrastructure/multi_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logDecision } from '@/lib/logger';

/**
 * SPEC 0070 RF3 — what this connection's adapter + engine ECU accept to read faster. Probed once
 * per connection, lazily (before the first batch read), so a connection that never batches stays
 * byte-identical (replayed traces, SPEC 0061 precedent). Every lever defaults to today's behaviour.
 */
export interface LinkTuning {
  /** Mode 01 answered on the engine's physical header 7E0 (one responder, no ATSH switch next to DIDs). */
  readonly physicalObd: boolean;
  /** The response-count digit is accepted (used only with physicalObd: one responder). */
  readonly countHint: boolean;
  /** `01 P1 P2…` answered with every requested PID. */
  readonly multiPid: boolean;
  /** `22 D1 D2…` on the engine; null until its first packed request (the probe itself). */
  readonly multiDid: boolean | null;
  /** SPEC 0084: why a packing lever is off (error or raw answer), so an exported trip explains itself. */
  readonly multiPidNote?: string;
  readonly multiDidNote?: string;
}

export const NO_TUNING: LinkTuning = { physicalObd: false, countHint: false, multiPid: false, multiDid: false };

/** null = inconclusive (the engine did not answer `01 00` at all: ignition off?); probe again later. */
export type ProbeResult = LinkTuning | null;

/** Sends one request (the connector's sendAllEcu); each call is its own transport operation. */
export type ProbeSend = (data: Buffer, options: SendOptions) => Promise<EcuMessage[]>;

const ENGINE_RESPONSE = '7E8';
/**
 * Candidates for the multi-PID probe pair, with their J1979 data lengths. SPEC 0084: two data PIDs,
 * never a range marker (00, 20...): an ECU may refuse to mix a bitmap with data in one request, and
 * the app itself never packs a marker.
 */
const PAIR_CANDIDATES: ReadonlyArray<readonly [number, number]> = [
  [0x0c, 2],
  [0x0d, 1],
  [0x05, 1],
  [0x04, 1]
];

/** The engine's answer (7E8), or the first one when the adapter gives no headers. */
export function engineAnswer(messages: readonly EcuMessage[]): Buffer | null {
  if (messages.length === 0) return null;
  if (messages.every((m) => m.ecu === null)) return messages[0].data;
  return messages.find((m) => m.ecu === ENGINE_RESPONSE)?.data ?? null;
}

/** Bit of PID `pid` (1-0x20) in the `41 00` bitmap. */
function advertised(bitmap: readonly number[], pid: number): boolean {
  const i = pid - 1;
  return (bitmap[i >> 3] & (0x80 >> (i & 7))) !== 0;
}

/** Runs one probe step; any adapter/ECU failure is «not supported», only a link loss propagates. */
async function attempt(send: ProbeSend, data: Buffer, options: SendOptions, step: string, onError?: (why: string) => void): Promise<Buffer | null> {
  try {
    return engineAnswer(await send(data, options));
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    const { error: name, errorMessage } = errorMeta(error);
    onError?.(`${name}: ${errorMessage}`);
    logDecision('link_tuning', { rule: `probe_${step}`, measured: 'error', threshold: null, result: 'rejected', ...errorMeta(error) });
    return null;
  }
}

/** The 4 bitmap bytes of a `41 00` answer. Bytes by hand: on Hermes a reply may be a plain Uint8Array. */
const bitmapOf = (resp: ArrayLike<number> | null): number[] | null =>
  resp !== null && resp.length >= 6 && resp[0] === 0x41 && resp[1] === 0x00 ? [resp[2], resp[3], resp[4], resp[5]] : null;

/** Spaced hex by hand: on Hermes a reply may be a plain Uint8Array. */
const hexOf = (bytes: ArrayLike<number>): string => Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

const sameBytes = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);

/**
 * (1) `01 00` on the physical header 7E0 → physicalObd; if not, `01 00` functional is the baseline
 * (neither answers = inconclusive). (2) with physical, `01 00` + hint 1 → countHint. (3) `01 PP QQ`
 * (both advertised, known lengths) → multiPid when both come back whole.
 */
export async function probeLinkTuning(send: ProbeSend): Promise<ProbeResult> {
  const request = Buffer.from([0x01, 0x00]);
  const physical = bitmapOf(await attempt(send, request, { physical: true }, 'physical'));
  const physicalObd = physical !== null;
  const baseline = physical ?? bitmapOf(await attempt(send, request, {}, 'baseline'));
  if (baseline === null) {
    logDecision('link_tuning', { rule: 'probe_baseline', measured: 'no 41 00', threshold: '41 00 from the engine', result: 'inconclusive' });
    return null;
  }
  logDecision('link_tuning', { rule: 'physical_obd', measured: physicalObd, threshold: '41 00 on 7E0', result: physicalObd ? 'on' : 'off' });

  let countHint = false;
  if (physicalObd) {
    // Exactly `41 00` + 4 bytes: an adapter that forwards the digit as a data byte (`01 00 01`) gets a
    // longer, multi-PID answer that also starts with the bitmap, and must not pass.
    const resp = await attempt(send, request, { physical: true, responses: 1 }, 'count_hint');
    const hinted = resp !== null && resp.length === 6 ? bitmapOf(resp) : null;
    countHint = hinted !== null && sameBytes(hinted, baseline);
  }
  logDecision('link_tuning', { rule: 'count_hint', measured: countHint, threshold: physicalObd ? '41 00 to 0100 1' : 'needs physical_obd', result: countHint ? 'on' : 'off' });

  let multiPid = false;
  let note: string | undefined;
  const pair = PAIR_CANDIDATES.filter(([pid]) => advertised(baseline, pid)).slice(0, 2);
  const ids = pair.map(([pid]) => pid);
  if (pair.length === 2) {
    const lengths = new Map<number, number>(pair);
    const lengthOf = (id: number): number | undefined => lengths.get(id);
    const options: SendOptions = {
      physical: physicalObd,
      responses: countHint ? expectedFrames(multiPidReplyLength(ids, lengthOf) as number) : undefined
    };
    const resp = await attempt(send, buildMultiPidRequest(ids), options, 'multi_pid', (why) => {
      note = why;
    });
    try {
      multiPid = resp !== null && parseMultiPidResponse(resp, ids, lengthOf).size === 2;
    } catch {
      multiPid = false; // malformed / truncated
    }
    if (!multiPid) note = resp === null ? note ?? 'no answer from the engine' : `answered ${hexOf(resp)}`;
  } else {
    note = 'no probe pair advertised';
  }
  logDecision('link_tuning', {
    rule: 'multi_pid',
    measured: note ?? multiPid,
    threshold: pair.length === 2 ? `01 ${hexOf(ids)} answered whole` : 'two known PIDs advertised',
    result: multiPid ? 'on' : 'off'
  });
  return { physicalObd, countHint, multiPid, multiDid: null, ...(note === undefined ? {} : { multiPidNote: note }) };
}
