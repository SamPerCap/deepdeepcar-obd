import { isNonEngineRef, livePollInterval, NON_ENGINE_POLL_MS, planPollCycle, pollTarget, SLOW_POLL_MS } from './poll_plan';

/** SPEC 0062 RF5 / AC4 (pure part): grouping per header and the non-engine rate limit. */
describe('pollTarget', () => {
  it.each([
    ['PID:0C', '7DF'],
    ['DID:11BD', '7E0'],
    ['IDE00193', '7E0'],
    ['DID:2203@714', '714'],
    ['DID:0030@7E1', '7E1'],
    ['DID:11BD@7E0', '7E0']
  ])('%s goes out on %s', (ref, target) => {
    expect(pollTarget(ref)).toBe(target);
  });

  it('only gateway / other-ECU DIDs are rate-limited', () => {
    expect(isNonEngineRef('DID:2203@714')).toBe(true);
    expect(isNonEngineRef('DID:0030@7E1')).toBe(true);
    expect(isNonEngineRef('PID:0C')).toBe(false);
    expect(isNonEngineRef('DID:11BD')).toBe(false);
  });
});

describe('planPollCycle', () => {
  it('groups by header in order of first appearance, input order inside each group', () => {
    const refs = ['DID:2203@714', 'PID:0C', 'DID:11BD', 'DID:2A0A@710', 'DID:1014@714', 'PID:0D', 'DID:14B4'];
    expect(planPollCycle(refs, new Map(), 0)).toEqual([
      'DID:2203@714',
      'DID:1014@714',
      'PID:0C',
      'PID:0D',
      'DID:11BD',
      'DID:14B4',
      'DID:2A0A@710'
    ]);
  });

  it('AC4: two 714 codes and one engine code = one header change per unit per cycle', () => {
    const plan = planPollCycle(['DID:2203@714', 'DID:11BD', 'DID:1014@714'], new Map(), 0);
    const switches = plan.filter((ref, i) => i === 0 || pollTarget(ref) !== pollTarget(plan[i - 1])).map(pollTarget);
    expect(switches).toEqual(['714', '7E0']);
  });

  it('AC4: a unit code is not read again before NON_ENGINE_POLL_MS; engine codes every cycle', () => {
    const refs = ['DID:2203@714', 'DID:11BD', 'PID:0C'];
    const polledAt = new Map<string, number>();
    const cycle = (now: number): string[] => {
      const plan = planPollCycle(refs, polledAt, now);
      for (const ref of plan) polledAt.set(ref, now);
      return plan;
    };
    const reads: Record<string, number[]> = {};
    for (let t = 0; t <= 10_000; t += 1000) for (const ref of cycle(t)) (reads[ref] ??= []).push(t);
    expect(reads['DID:11BD']).toHaveLength(11);
    expect(reads['PID:0C']).toHaveLength(11);
    const unit = reads['DID:2203@714'];
    expect(unit).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    for (let i = 1; i < unit.length; i++) expect(unit[i] - unit[i - 1]).toBeGreaterThanOrEqual(NON_ENGINE_POLL_MS);
  });

  it('SPEC 0084: with the live intervals, coolant and voltage every 5 s, rpm every tick, units every 2 s', () => {
    const refs = ['PID:0C', 'PID:05', 'PID:42', 'DID:2203@714'];
    const polledAt = new Map<string, number>();
    const reads = new Map<string, number>();
    for (let t = 0; t < 60_000; t += 1000) {
      for (const ref of planPollCycle(refs, polledAt, t, livePollInterval)) {
        polledAt.set(ref, t);
        reads.set(ref, (reads.get(ref) ?? 0) + 1);
      }
    }
    const every = (ms: number): number => 60_000 / ms;
    expect(Object.fromEntries(reads)).toEqual({
      'PID:0C': every(1000), 'PID:05': every(SLOW_POLL_MS), 'PID:42': every(SLOW_POLL_MS), 'DID:2203@714': every(NON_ENGINE_POLL_MS)
    });
  });

  it('an empty or all-throttled cycle reads nothing', () => {
    expect(planPollCycle([], new Map(), 0)).toEqual([]);
    expect(planPollCycle(['DID:2203@714'], new Map([['DID:2203@714', 0]]), NON_ENGINE_POLL_MS - 1)).toEqual([]);
  });
});
