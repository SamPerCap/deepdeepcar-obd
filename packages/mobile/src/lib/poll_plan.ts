import { parseSensorKey } from '@/core/value_objects/sensor_definition';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';

/**
 * SPEC 0062 RF5: a code of a gateway-routed unit ('DID:2203@714') is read at most every 2 s.
 * Switching the adapter to a unit costs extra AT commands (header + receive filter + flow control),
 * and none of the units' values (temperatures, odometer, battery) changes faster than that.
 */
export const NON_ENGINE_POLL_MS = 2000;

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
 * @param lastPolledAt when each ref was last sent (the caller records it as it reads).
 */
export function planPollCycle(
  refs: readonly string[],
  lastPolledAt: ReadonlyMap<string, number>,
  now: number,
  minIntervalMs: number = NON_ENGINE_POLL_MS
): string[] {
  const groups = new Map<string, string[]>();
  for (const ref of refs) {
    if (isNonEngineRef(ref)) {
      const last = lastPolledAt.get(ref);
      if (last !== undefined && now - last < minIntervalMs) continue;
    }
    const target = pollTarget(ref);
    const group = groups.get(target);
    if (group) group.push(ref);
    else groups.set(target, [ref]);
  }
  return [...groups.values()].flat();
}
