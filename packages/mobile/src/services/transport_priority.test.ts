/** Auditoría P1-4 — cola de transporte con prioridad (alertas > interactivo > en vivo), FIFO dentro de cada nivel. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
jest.mock('@/store/device_store', () => ({ useDeviceStore: { getState: () => ({ activeSession: null }) } }));

import fc from 'fast-check';
import { enqueueTransportOp, cancelPendingTransportOps, type TransportPriority } from './sensor_reader';

function gate(): { promise: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

describe('enqueueTransportOp con prioridad (P1-4)', () => {
  it('con una operación en vuelo, las pendientes salen por prioridad y luego por orden de llegada', async () => {
    const order: string[] = [];
    const g = gate();
    const first = enqueueTransportOp(async () => {
      order.push('live-0');
      await g.promise;
    });
    await new Promise((r) => setTimeout(r, 0)); // live-0 ya en vuelo
    const ops = [
      enqueueTransportOp(async () => void order.push('live-1')),
      enqueueTransportOp(async () => void order.push('inter-1'), 'interactive'),
      enqueueTransportOp(async () => void order.push('alert-1'), 'alert'),
      enqueueTransportOp(async () => void order.push('inter-2'), 'interactive'),
      enqueueTransportOp(async () => void order.push('alert-2'), 'alert')
    ];
    await Promise.resolve();
    g.open();
    await Promise.all([first, ...ops]);
    expect(order).toEqual(['live-0', 'alert-1', 'alert-2', 'inter-1', 'inter-2', 'live-1']);
  });

  it('nunca hay dos operaciones a la vez y un fallo no rompe la cola', async () => {
    let inFlight = 0;
    let max = 0;
    const op = (fail: boolean) => async () => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      if (fail) throw new Error('x');
    };
    const results = await Promise.allSettled([
      enqueueTransportOp(op(true)),
      enqueueTransportOp(op(false), 'alert'),
      enqueueTransportOp(op(true), 'interactive'),
      enqueueTransportOp(op(false))
    ]);
    expect(max).toBe(1);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'rejected', 'fulfilled']);
  });

  it('propiedad: el orden de ejecución de lo encolado tras una operación bloqueante es (prioridad, llegada)', async () => {
    const rank: Record<TransportPriority, number> = { alert: 0, interactive: 1, live: 2 };
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom<TransportPriority>('alert', 'interactive', 'live'), { maxLength: 12 }), async (prios) => {
        const order: number[] = [];
        const g = gate();
        const head = enqueueTransportOp(() => g.promise);
        const all = prios.map((p, i) => enqueueTransportOp(async () => void order.push(i), p));
        g.open();
        await Promise.all([head, ...all]);
        const expected = prios.map((p, i) => ({ p, i })).sort((a, b) => rank[a.p] - rank[b.p] || a.i - b.i).map((x) => x.i);
        expect(order).toEqual(expected);
      })
    );
  });

  it('cancelPendingTransportOps rechaza lo pendiente (huérfanas tras un corte) pero no la operación en vuelo', async () => {
    const g = gate();
    const running = enqueueTransportOp(() => g.promise.then(() => 'ok'));
    const orphan = enqueueTransportOp(async () => 'never');
    await Promise.resolve();
    cancelPendingTransportOps(new Error('link lost'));
    g.open();
    await expect(running).resolves.toBe('ok');
    await expect(orphan).rejects.toThrow('link lost');
  });
});
