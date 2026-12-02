import type { SessionTrace } from '@/core/value_objects/session_trace';
import { ReplayBleBytePipe, REPLAY_NO_DATA } from './replay_byte_pipe';

const hex = (s: string): string => Buffer.from(s, 'ascii').toString('hex');

function trace(): SessionTrace {
  return {
    header: { format: 'ddc-trace', version: 1, startedAt: null, appVersion: 't', adapter: {}, note: '' },
    frames: [
      { seq: 0, tMs: 0, dir: 'open', hex: '' },
      { seq: 1, tMs: 10, dir: 'tx', hex: hex('01 0c\r') },
      { seq: 2, tMs: 50, dir: 'rx', hex: hex('410C0C80\r\r>') },
      { seq: 3, tMs: 60, dir: 'tx', hex: hex('010C\r') },
      { seq: 4, tMs: 90, dir: 'rx', hex: hex('410C1AF8\r\r>') }
    ]
  };
}

describe('ReplayBleBytePipe (SPEC 0044)', () => {
  it('returns the recorded rx per normalized tx, cycling through them', async () => {
    const pipe = new ReplayBleBytePipe(trace(), { delayMs: 0 });
    await pipe.open('DEMO');
    const read = async (cmd: string): Promise<string> => (await pipe.writeAndRead(Buffer.from(cmd))).toString('ascii');
    expect(await read('010C\r')).toBe('410C0C80\r\r>');
    expect(await read('01 0C\r')).toBe('410C1AF8\r\r>');
    expect(await read('010c\r')).toBe('410C0C80\r\r>');
  });

  it('CA4: an unknown tx returns NO DATA ending in the > prompt', async () => {
    const pipe = new ReplayBleBytePipe(trace(), { delayMs: 0 });
    await pipe.open('DEMO');
    const reply = (await pipe.writeAndRead(Buffer.from('0902\r'))).toString('ascii');
    expect(reply).toBe(REPLAY_NO_DATA);
    expect(reply).toContain('NO DATA');
    expect(reply.endsWith('>')).toBe(true);
  });

  it('rejects writeAndRead before open, and isOpen tracks open/close', async () => {
    const pipe = new ReplayBleBytePipe(trace());
    await expect(pipe.writeAndRead(Buffer.from('010C\r'))).rejects.toThrow();
    await pipe.open('DEMO');
    expect(pipe.isOpen()).toBe(true);
    await pipe.close();
    expect(pipe.isOpen()).toBe(false);
  });

  describe('timing', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('realtime mode waits the recorded tx->rx latency; default waits 20 ms', async () => {
      const rt = new ReplayBleBytePipe(trace(), { realtime: true });
      await rt.open('DEMO');
      let done = false;
      void rt.writeAndRead(Buffer.from('010C\r')).then(() => (done = true));
      await jest.advanceTimersByTimeAsync(39);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);

      const fixed = new ReplayBleBytePipe(trace());
      await fixed.open('DEMO');
      let fixedDone = false;
      void fixed.writeAndRead(Buffer.from('010C\r')).then(() => (fixedDone = true));
      await jest.advanceTimersByTimeAsync(20);
      expect(fixedDone).toBe(true);
    });

    it('close() cancels pending timers and settles in-flight reads (no leak)', async () => {
      const pipe = new ReplayBleBytePipe(trace(), { delayMs: 10_000 });
      await pipe.open('DEMO');
      const pending = pipe.writeAndRead(Buffer.from('010C\r'));
      expect(jest.getTimerCount()).toBe(1);
      await pipe.close();
      expect(jest.getTimerCount()).toBe(0);
      await expect(pending).resolves.toBeInstanceOf(Buffer);
    });
  });
});
