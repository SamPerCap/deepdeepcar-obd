import { parseSensorKey } from '@/core/value_objects/sensor_definition';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';

/**
 * SPEC 0062 RF5: a code of a gateway-routed unit ('DID:2203@714') is read at most every 2 s.
 * Switching the adapter to a unit costs extra AT commands (header + receive filter + flow control),
 * and none of the units' values (temperatures, odometer, battery) changes faster than that.
 */
export const NON_ENGINE_POLL_MS = 2000;

/**
 * SPEC 0084: engine values that move over tens of seconds (temperatures, supply voltage, levels,
 * odometers). A pinned one is read every 5 s instead of every tick: in the trips of 2026-12-23 the
 * pins took a third of all reads. Alerts and the health check read on their own path.
 */
export const SLOW_POLL_MS = 5000;
export const SLOW_ENGINE_REFS: ReadonlySet<string> = new Set([
  'PID:05', 'PID:0F', 'PID:21', 'PID:2F', 'PID:31', 'PID:33', 'PID:42', 'PID:46', 'PID:5C',
  'DID:10E0', 'DID:11BD'
]);

/** Least time between two reads of a ref in the live poll (0 = every tick). */
export function livePollInterval(ref: string): number {
  if (isNonEngineRef(ref)) return NON_ENGINE_POLL_MS;
  return SLOW_ENGINE_REFS.has(ref) ? SLOW_POLL_MS : 0;
}

/** Mode 01 PIDs go out on the functional broadcast header (7DF), not on 7E0. */
const BROADCAST_TARGET = '7DF';

/**
 * Header a ref is sent on: '7DF' for a PID, the unit for 'DID:xxxx@714', 7E0 for an engine DID.
 * Anything else (a legacy odxId 'IDE00193') is an engine DID.
 */
export function pollTarget(ref: string): string {
  const parsed = parseSensorKey(ref);
  if (!parsed) return ENGINE_ECU_ADDRESS;
  if (parsed.kind === 'PID') return BROADCAST_TARGET;
  return parsed.ecu ?? ENGINE_ECU_ADDRESS;
}

/** True for a code that is not on the engine nor a broadcast PID: subject to NON_ENGINE_POLL_MS. */
export function isNonEngineRef(ref: string): boolean {
  const target = pollTarget(ref);
  return target !== ENGINE_ECU_ADDRESS && target !== BROADCAST_TARGET;
}

/**
 * SPEC 0062 RF5: the refs one polling cycle reads, in order. Refs are grouped by target header
 * (groups in order of first appearance, refs inside a group in input order), so the connector
 * switches header once per unit per cycle. A non-engine ref read less than `minIntervalMs` ago
 * is left out of this cycle (its last reading stays on screen).
 * SPEC 0084: `intervalOf` sets the least time per ref (default: only non-engine refs wait).
 * @param lastPolledAt when each ref was last sent (the caller records it as it reads).
 */
export function planPollCycle(
  refs: readonly string[],
  lastPolledAt: ReadonlyMap<string, number>,
  now: number,
  intervalOf: (ref: string) => number = (ref) => (isNonEngineRef(ref) ? NON_ENGINE_POLL_MS : 0)
): string[] {
  const groups = new Map<string, string[]>();
  for (const ref of refs) {
    const last = lastPolledAt.get(ref);
    if (last !== undefined && now - last < intervalOf(ref)) continue;
    const target = pollTarget(ref);
    const group = groups.get(target);
    if (group) group.push(ref);
    else groups.set(target, [ref]);
  }
  return [...groups.values()].flat();
}
