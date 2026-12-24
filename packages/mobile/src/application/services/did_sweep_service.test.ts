import { runDidSweep, type DidSweepPorts, type SweepProgressEvent } from '@/application/services/did_sweep_service';
import { planSweep, type SweepProgress } from '@/application/services/did_sweep_plan';
import type { SweepChunkRecord, SweepSession } from '@/application/services/did_sweep_record';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

type Answer = number[] | Error | ((session: SweepSession) => number[] | Error);

const pos = (did: number, ...data: number[]): number[] => [0x62, did >> 8, did & 0xff, ...data];
const nrc = (code: number): number[] => [0x7f, 0x22, code];

/** Fake bus: per unit, DID → answer (or a queue of answers); anything else 7F 22 31. Logs every byte sent. */
class FakeBus {
  readonly calls: Array<{ ecu: string; bytes: number[] }> = [];
  readonly records: SweepChunkRecord[] = [];
  readonly sleeps: number[] = [];
  readonly sessions = new Map<string, SweepSession>();
  extendedAccepted = true;
  onRequest?: (ecu: string, did: number) => void;

  constructor(private readonly answers: Record<string, Record<number, Answer | Answer[]>>) {}

  ports(): DidSweepPorts {
    let clock = 0;
    return {
      request: async (ecu, data) => {
        this.calls.push({ ecu, bytes: [...data] });
        const did = (data[1] << 8) | data[2];
        this.onRequest?.(ecu, did);
        const entry = this.answers[ecu]?.[did];
        let answer: Answer = nrc(0x31);
        if (Array.isArray(entry) && entry.length > 0 && !(typeof entry[0] === 'number')) {
          answer = (entry as Answer[]).length > 1 ? (entry as Answer[]).shift()! : (entry as Answer[])[0];
        } else if (entry !== undefined) answer = entry as Answer;
        const resolved = typeof answer === 'function' ? answer(this.sessionOf(ecu)) : answer;
        if (resolved instanceof Error) throw resolved;
        return Buffer.from(resolved);
      },
      sessionOf: (ecu) => this.sessionOf(ecu),
      openExtendedSession: async (ecu) => {
        this.calls.push({ ecu, bytes: [0x10, 0x03] });
        if (this.extendedAccepted) this.sessions.set(ecu, '03');
        return this.extendedAccepted;
      },
      closeExtendedSession: async (ecu) => {
        this.calls.push({ ecu, bytes: [0x10, 0x01] });
        this.sessions.delete(ecu);
      },
      saveChunk: async (record) => {
        this.records.push(record);
      },
      sleep: async (ms) => {
        this.sleeps.push(ms);
      },
      now: () => (clock += 10)
    };
  }

  sessionOf(ecu: string): SweepSession {
    return this.sessions.get(ecu) ?? '01';
  }

  progress(): SweepProgress[] {
    return this.records.map((r) => ({ ecu: r.ecu, start: r.start, end: r.end, doneUntil: r.doneUntil, startedAt: 0, updatedAt: r.at }));
  }
}

const OPTS = { vehicleId: 'v1', delayMs: 30, backoffMs: 1000 };
const plan1 = (ecu: string, start: number, end: number) => planSweep([ecu], { [ecu]: [{ start, end }] }, []);
const statusOf = (bus: FakeBus) => Object.fromEntries(bus.records.flatMap((r) => r.hits.map((h) => [h.did, h])));

describe('SPEC 0065 AC2 runner classification', () => {
  it('classifies positive / 31 / 33 / 22 / NO DATA / timeout and keeps the full payload', async () => {
    const long = Array.from({ length: 20 }, (_, i) => i);
    const bus = new FakeBus({
      '7E0': {
        0x1100: pos(0x1100, ...long),
        0x1101: nrc(0x31),
        0x1102: nrc(0x33),
        0x1103: nrc(0x12),
        0x1104: new Elm327Error('NO DATA'),
        0x1105: new TimeoutError(200),
        0x1106: [0x62, 0x99, 0x99, 1]
      }
    });
    bus.extendedAccepted = false;
    await runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x1106), OPTS);
    const [rec] = bus.records;
    expect(rec.stats).toMatchObject({ n: 7, positive: 1, nrcCounts: { '31': 1, '33': 1, '12': 1 }, noResponse: 2, errors: 1 });
    expect(rec.hits).toEqual([{ ecu: '7E0', did: '1100', bytesHex: long.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(''), length: 20, session: '01' }]);
    expect(rec.doneUntil).toBe(0x1106);
    expect(bus.sleeps.filter((s) => s === 30)).toHaveLength(6); // between requests, not after the last
  });

  it('NRC 0x21: waits the back-off and retries once; busy twice = ERROR', async () => {
    const bus = new FakeBus({ '7E0': { 0x1100: [nrc(0x21), pos(0x1100, 7)], 0x1101: nrc(0x21) } });
    await runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x1101), OPTS);
    expect(statusOf(bus)['1100'].bytesHex).toBe('07');
    expect(bus.records[0].stats.errors).toBe(1);
    expect(bus.sleeps.filter((s) => s === 1000)).toHaveLength(2);
    expect(bus.calls.filter((c) => c.bytes[2] === 0x01)).toHaveLength(2);
  });

  it('third consecutive timeout: back-off and one retry, then ERROR', async () => {
    const t = new TimeoutError(200);
    const bus = new FakeBus({ '7E0': { 0x1100: t, 0x1101: t, 0x1102: t, 0x1103: pos(0x1103, 1) } });
    await runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x1103), OPTS);
    expect(bus.records[0].stats).toMatchObject({ noResponse: 2, errors: 1, positive: 1 });
    expect(bus.calls.filter((c) => c.bytes[2] === 0x02)).toHaveLength(2);
    expect(bus.sleeps).toContain(1000);
  });

  it('protected DIDs are re-probed once in 10 03; the unit is asked for 10 03 once per run', async () => {
    const extendedOnly: Answer = (s) => (s === '03' ? pos(0x1150, 0xaa) : nrc(0x22));
    const bus = new FakeBus({ '7E0': { 0x1150: extendedOnly, 0x1151: nrc(0x33), 0x1250: nrc(0x7f) } });
    await runDidSweep(bus.ports(), planSweep(['7E0'], { '7E0': [{ start: 0x1150, end: 0x1151 }, { start: 0x1250, end: 0x1250 }] }, []), OPTS);
    expect(statusOf(bus)['1150']).toMatchObject({ bytesHex: 'AA', session: '03' });
    expect(bus.calls.filter((c) => c.bytes[0] === 0x10)).toHaveLength(1);
    expect(bus.calls.filter((c) => c.bytes[2] === 0x51)).toHaveLength(2); // 0x33 retried in 03, still locked
    expect(bus.records[0].stats.nrcCounts).toEqual({ '33': 1 });
  });

  it('a unit goes back to the default session after each re-probe, so no keep-alive outlives it', async () => {
    const extendedOnly = (did: number): Answer => (s) => (s === '03' ? pos(did, 0xaa) : nrc(0x22));
    const bus = new FakeBus({ '714': { 0x2200: extendedOnly(0x2200), 0x2300: extendedOnly(0x2300) } });
    await runDidSweep(bus.ports(), planSweep(['714'], { '714': [{ start: 0x2200, end: 0x2200 }, { start: 0x2300, end: 0x2300 }] }, []), OPTS);
    expect(bus.calls.map((c) => c.bytes[0] === 0x10 ? `10 0${c.bytes[1]}` : '22')).toEqual(['22', '10 03', '22', '10 01', '22', '10 03', '22', '10 01']);
    expect(statusOf(bus)['2300']).toMatchObject({ bytesHex: 'AA', session: '03' });
  });

  it('closes the unit session also when the run is cancelled during the re-probe', async () => {
    const abort = new AbortController();
    const bus = new FakeBus({ '714': { 0x2200: nrc(0x22), 0x2201: nrc(0x22) } });
    bus.onRequest = () => {
      if (bus.sessionOf('714') === '03') abort.abort();
    };
    await runDidSweep(bus.ports(), plan1('714', 0x2200, 0x2201), { ...OPTS, signal: abort.signal });
    expect(bus.sessionOf('714')).toBe('01');
  });

  it('a unit that rejects 10 03 is not asked again in the same run and nothing is re-probed', async () => {
    const bus = new FakeBus({ '714': { 0x2200: nrc(0x22), 0x2300: nrc(0x22) } });
    bus.extendedAccepted = false;
    await runDidSweep(bus.ports(), planSweep(['714'], { '714': [{ start: 0x2200, end: 0x2200 }, { start: 0x2300, end: 0x2300 }] }, []), OPTS);
    expect(bus.calls.filter((c) => c.bytes[0] === 0x10)).toHaveLength(1);
    expect(bus.calls.filter((c) => c.bytes[0] === 0x22)).toHaveLength(2);
  });

  it('never sends anything but 22 hi lo and 10 03 (call log)', async () => {
    const bus = new FakeBus({ '7E0': { 0x1100: nrc(0x22), 0x1101: nrc(0x21), 0x1102: pos(0x1102, 1) }, '714': { 0x2203: pos(0x2203, 0, 1, 2) } });
    await runDidSweep(bus.ports(), planSweep(['7E0', '714'], { '7E0': [{ start: 0x1100, end: 0x11ff }], '714': [{ start: 0x2200, end: 0x22ff }] }, []), OPTS);
    for (const c of bus.calls) {
      const ok = (c.bytes[0] === 0x22 && c.bytes.length === 3) || (c.bytes[0] === 0x10 && c.bytes[1] === 0x03 && c.bytes.length === 2);
      expect(ok).toBe(true);
    }
    expect(bus.calls.length).toBeGreaterThan(512);
  });

  it('a positive answer with a wrong echo or nothing after it is a protocol ERROR', async () => {
    const bus = new FakeBus({ '7E0': { 0x1100: [0x62, 0x11, 0x00], 0x1101: new ProtocolError('bad') } });
    await runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x1101), OPTS);
    expect(bus.records[0].stats.errors).toBe(2);
  });
});

describe('SPEC 0065 adapter limits', () => {
  it('no receive filter: the unit is skipped (no progress stored) and the next unit is swept', async () => {
    const bus = new FakeBus({ '714': { 0x2200: new AdapterUnsupportedError('no filter') }, '710': { 0x2a0a: pos(0x2a0a, 0x37) } });
    const logs: string[] = [];
    const ports = { ...bus.ports(), log: (m: string) => logs.push(m) };
    const res = await runDidSweep(ports, planSweep(['714', '710'], { '714': [{ start: 0x2200, end: 0x22ff }], '710': [{ start: 0x2a00, end: 0x2aff }] }, []), OPTS);
    expect(res.skippedUnits).toEqual(['714']);
    expect(bus.calls.filter((c) => c.ecu === '714')).toHaveLength(1);
    expect(bus.records.map((r) => r.ecu)).toEqual(['710']);
    expect(logs).toHaveLength(1);
  });

  it('no flow control: that DID is an adapter ERROR and the sweep goes on', async () => {
    const fc = new AdapterUnsupportedError('fc', undefined, 'no_flow_control');
    const bus = new FakeBus({ '714': { 0x2200: fc, 0x2201: pos(0x2201, 1) } });
    await runDidSweep(bus.ports(), plan1('714', 0x2200, 0x2201), OPTS);
    expect(bus.records[0].stats).toMatchObject({ errors: 1, positive: 1 });
  });
});

describe('SPEC 0065 AC3 cancel and resume', () => {
  it('cancel mid-chunk stops after the in-flight request; resume continues with no DID sent twice', async () => {
    const bus = new FakeBus({ '7E0': { 0x1105: pos(0x1105, 5), 0x1180: pos(0x1180, 0x80) } });
    const controller = new AbortController();
    bus.onRequest = (_ecu, did) => {
      if (did === 0x1110) controller.abort();
    };
    const ranges = { '7E0': [{ start: 0x1100, end: 0x11ff }, { start: 0x1200, end: 0x120f }] };
    const first = await runDidSweep(bus.ports(), planSweep(['7E0'], ranges, []), { ...OPTS, signal: controller.signal });
    expect(first.cancelled).toBe(true);
    expect(bus.calls[bus.calls.length - 1].bytes).toEqual([0x22, 0x11, 0x10]);
    expect(bus.records).toHaveLength(1);
    expect(bus.records[0]).toMatchObject({ start: 0x1100, end: 0x11ff, doneUntil: 0x1110 });

    bus.onRequest = undefined;
    const resumedPlan = planSweep(['7E0'], ranges, bus.progress());
    expect(resumedPlan[0].ids[0]).toBe(0x1111);
    const second = await runDidSweep(bus.ports(), resumedPlan, OPTS);
    expect(second.cancelled).toBe(false);
    const sent = bus.calls.filter((c) => c.bytes[0] === 0x22).map((c) => (c.bytes[1] << 8) | c.bytes[2]);
    expect(new Set(sent).size).toBe(sent.length);
    expect(sent).toHaveLength(256 + 16);
    expect(Object.keys(statusOf(bus)).sort()).toEqual(['1105', '1180']);
    expect(planSweep(['7E0'], ranges, bus.progress())).toEqual([]);
  });

  it('cancel during a busy back-off sends nothing more and leaves that DID for the resume', async () => {
    const bus = new FakeBus({ '7E0': { 0x1101: nrc(0x21) } });
    const controller = new AbortController();
    const ports = bus.ports();
    const sleep = ports.sleep;
    ports.sleep = async (ms, signal) => {
      if (ms === 1000) controller.abort();
      return sleep(ms, signal);
    };
    const res = await runDidSweep(ports, plan1('7E0', 0x1100, 0x11ff), { ...OPTS, signal: controller.signal });
    expect(res.cancelled).toBe(true);
    expect(bus.calls.map((c) => c.bytes[2])).toEqual([0x00, 0x01]);
    expect(bus.records[0]).toMatchObject({ doneUntil: 0x1100 });
    expect(planSweep(['7E0'], { '7E0': [{ start: 0x1100, end: 0x11ff }] }, bus.progress())[0].ids[0]).toBe(0x1101);
  });

  it('a link loss persists what the chunk probed and rethrows', async () => {
    const bus = new FakeBus({ '7E0': { 0x1101: pos(0x1101, 1), 0x1103: new ConnectionError('lost') } });
    await expect(runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x11ff), OPTS)).rejects.toBeInstanceOf(ConnectionError);
    expect(bus.records).toHaveLength(1);
    expect(bus.records[0]).toMatchObject({ doneUntil: 0x1102 });
    expect(bus.records[0].hits.map((h) => h.did)).toEqual(['1101']);
  });

  it('reports progress per unit with the current DID and each chunk summary', async () => {
    const bus = new FakeBus({ '714': { 0x2203: pos(0x2203, 1) } });
    const events: SweepProgressEvent[] = [];
    await runDidSweep(bus.ports(), plan1('714', 0x2200, 0x2203), { ...OPTS, onProgress: (e) => events.push(e) });
    expect(events[0]).toMatchObject({ ecu: '714', done: 0, total: 4, currentDid: '2200' });
    const last = events[events.length - 1];
    expect(last).toMatchObject({ ecu: '714', done: 4, total: 4, hits: 1, currentDid: null });
    expect(last.chunk?.stats.positive).toBe(1);
  });

  describe('SPEC 0071', () => {
    const noData = (): Error => new Elm327Error('NO DATA');

    it('RF2: a run of NO_RESPONSE ends the sweep as silent without recording those answers', async () => {
      const answers: Record<number, Answer> = { 0x1100: pos(0x1100, 1) };
      for (let d = 0x1103; d <= 0x11ff; d++) answers[d] = noData;
      const bus = new FakeBus({ '7E0': answers });
      const res = await runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x11ff), { ...OPTS, silentRun: 8 });
      expect(res).toMatchObject({ silent: true, cancelled: false, hits: 1 });
      expect(bus.calls).toHaveLength(3 + 8); // stops at the 8th NO DATA in a row
      expect(bus.records).toHaveLength(1);
      expect(bus.records[0]).toMatchObject({ doneUntil: 0x1102 });
      expect(bus.records[0].stats.noResponse).toBe(0);
      // the resume asks the silent DIDs again
      expect(planSweep(['7E0'], { '7E0': [{ start: 0x1100, end: 0x11ff }] }, bus.progress())[0].ids[0]).toBe(0x1103);
    });

    it('RF2: fewer NO_RESPONSE than the limit are recorded and the run goes on', async () => {
      const bus = new FakeBus({ '7E0': { 0x1101: noData, 0x1102: noData, 0x1103: pos(0x1103, 2) } });
      const res = await runDidSweep(bus.ports(), plan1('7E0', 0x1100, 0x1105), { ...OPTS, silentRun: 3 });
      expect(res.silent).toBeUndefined();
      expect(bus.records[0].stats.noResponse).toBe(2);
    });

    it('RF4: pace replaces the fixed delay and runs after each chunk; the lease is released before writes, back-offs and 10 03', async () => {
      const bus = new FakeBus({ '7E0': { 0x1101: nrc(0x22), 0x1102: [nrc(0x21), pos(0x1102, 1)] } });
      const log: string[] = [];
      const ports = bus.ports();
      const save = ports.saveChunk;
      const sleep = ports.sleep;
      const open = ports.openExtendedSession;
      const req = ports.request;
      ports.request = (ecu, data) => {
        log.push(`req ${data[2].toString(16)}`);
        return req(ecu, data);
      };
      ports.saveChunk = (r) => {
        log.push('save');
        return save(r);
      };
      ports.sleep = (ms, signal) => {
        log.push(`sleep ${ms}`);
        return sleep(ms, signal);
      };
      ports.openExtendedSession = (ecu) => {
        log.push('1003');
        return open(ecu);
      };
      ports.pace = async () => void log.push('pace');
      ports.release = () => void log.push('release');
      await runDidSweep(ports, plan1('7E0', 0x1100, 0x1103), OPTS);
      expect(log).toEqual([
        'req 0', 'pace',
        'req 1', 'pace',
        'req 2', 'release', 'sleep 1000', 'req 2', 'pace',
        'req 3',
        'release', '1003', 'pace', 'req 1',
        'release', 'save', 'pace',
        'release'
      ]);
    });
  });
});
