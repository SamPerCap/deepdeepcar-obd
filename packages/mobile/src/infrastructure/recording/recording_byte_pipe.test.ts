jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import type { TraceFrame } from '@/core/value_objects/session_trace';
import { RecordingBleBytePipe, TraceSink } from './recording_byte_pipe';
import { logWarn } from '@/lib/logger';

function innerPipe(replies: string[]): BleBytePipe {
  const queue = [...replies];
  let open = false;
  return {
    open: jest.fn(async () => {
      open = true;
    }),
    close: jest.fn(async () => {
      open = false;
    }),
    isOpen: () => open,
    drain: jest.fn(async () => undefined),
    writeAndRead: jest.fn(async () => Buffer.from(queue.shift() ?? 'NO DATA\r\r>', 'ascii'))
  };
}

function clock(): () => number {
  let t = 1000;
  return () => (t += 5);
}

describe('RecordingBleBytePipe (SPEC 0044)', () => {
  it('CA1: records open/drain/tx/rx/close in order with increasing seq and leaves bytes untouched', async () => {
    const frames: TraceFrame[] = [];
    const flush = jest.fn();
    const sink: TraceSink = { append: (f) => void frames.push(f), flush };
    const pipe = new RecordingBleBytePipe(innerPipe(['OK\r\r>', '410C1AF8\r\r>']), sink, clock());

    await pipe.open('AA:BB');
    await pipe.drain(60, 500);
    const r1 = await pipe.writeAndRead(Buffer.from('ATE0\r', 'ascii'));
    const r2 = await pipe.writeAndRead(Buffer.from('010C\r', 'ascii'));
    await pipe.close();

    expect(r1.toString('ascii')).toBe('OK\r\r>');
    expect(r2.toString('ascii')).toBe('410C1AF8\r\r>');
    expect(frames.map((f) => f.dir)).toEqual(['open', 'drain', 'tx', 'rx', 'tx', 'rx', 'close']);
    expect(frames.map((f) => f.seq)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(frames[4].hex).toBe(Buffer.from('010C\r', 'ascii').toString('hex'));
    expect(frames[5].hex).toBe(Buffer.from('410C1AF8\r\r>', 'ascii').toString('hex'));
    expect(frames[0].tMs).toBe(0);
    for (let i = 1; i < frames.length; i++) expect(frames[i].tMs).toBeGreaterThan(frames[i - 1].tMs);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('CA2: a throwing or rejecting sink never breaks writeAndRead/close', async () => {
    const throwing: TraceSink = {
      append: () => {
        throw new Error('disk full');
      },
      flush: () => Promise.reject(new Error('flush failed'))
    };
    const pipe = new RecordingBleBytePipe(innerPipe(['OK\r\r>']), throwing);
    await pipe.open('AA:BB');
    await expect(pipe.writeAndRead(Buffer.from('ATE0\r'))).resolves.toEqual(Buffer.from('OK\r\r>'));
    await expect(pipe.close()).resolves.toBeUndefined();

    const rejecting: TraceSink = { append: () => Promise.reject(new Error('sqlite busy')) };
    const pipe2 = new RecordingBleBytePipe(innerPipe(['OK\r\r>']), rejecting);
    await pipe2.open('AA:BB');
    await expect(pipe2.writeAndRead(Buffer.from('ATE0\r'))).resolves.toEqual(Buffer.from('OK\r\r>'));
    await new Promise((r) => setImmediate(r));
    expect(logWarn).toHaveBeenCalled();
  });

  it('propagates inner writeAndRead errors (after recording the tx)', async () => {
    const frames: TraceFrame[] = [];
    const inner = innerPipe([]);
    (inner.writeAndRead as jest.Mock).mockRejectedValueOnce(new Error('GATT lost'));
    const pipe = new RecordingBleBytePipe(inner, { append: (f) => void frames.push(f) });
    await pipe.open('AA:BB');
    await expect(pipe.writeAndRead(Buffer.from('010C\r'))).rejects.toThrow('GATT lost');
    expect(frames.map((f) => f.dir)).toEqual(['open', 'tx']);
  });

  it('close() without open does not record nor flush twice', async () => {
    const flush = jest.fn();
    const pipe = new RecordingBleBytePipe(innerPipe([]), { append: jest.fn(), flush });
    await pipe.close();
    expect(flush).not.toHaveBeenCalled();
  });
});
