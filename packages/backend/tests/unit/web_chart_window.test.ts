import { createChart } from '../../public/js/chart.js';

describe('chart.js createChart (SPEC 0014, CA5)', () => {
  let mount: HTMLDivElement;

  beforeEach(() => {
    mount = document.createElement('div');
  });

  const makeFake = () => {
    const setData = jest.fn();
    const destroy = jest.fn();
    const fakeInstance = { setData, destroy };
    const fakeCtor = jest.fn(() => fakeInstance) as unknown as any;
    return { setData, destroy, fakeInstance, fakeCtor };
  };

  it('never lets the window exceed maxPoints; drops the oldest points', () => {
    const { fakeCtor, setData } = makeFake();
    const chart = createChart(mount, { maxPoints: 3 }, { uPlotCtor: fakeCtor });

    chart.push(1, 10);
    chart.push(2, 20);
    chart.push(3, 30);
    chart.push(4, 40);
    chart.push(5, 50);

    expect(chart.size()).toBe(3);

    const lastCall = setData.mock.calls.at(-1);
    const [xs, ys] = lastCall[0];
    expect(xs).toHaveLength(3);
    expect(ys).toHaveLength(3);
    expect(xs).toEqual([3, 4, 5]);
    expect(ys).toEqual([30, 40, 50]);
  });

  it('defaults maxPoints to 120', () => {
    const { fakeCtor } = makeFake();
    const chart = createChart(mount, {}, { uPlotCtor: fakeCtor });

    for (let i = 0; i < 200; i++) {
      chart.push(i, i);
    }

    expect(chart.size()).toBe(120);
  });

  it('reset() clears the window and pushes empty data to uPlot', () => {
    const { fakeCtor, setData } = makeFake();
    const chart = createChart(mount, { maxPoints: 3 }, { uPlotCtor: fakeCtor });

    chart.push(1, 10);
    chart.push(2, 20);

    chart.reset();

    expect(chart.size()).toBe(0);
    const lastCall = setData.mock.calls.at(-1);
    expect(lastCall[0]).toEqual([[], []]);
  });

  it('destroy() calls the underlying instance destroy once and is idempotent', () => {
    const { fakeCtor, destroy } = makeFake();
    const chart = createChart(mount, { maxPoints: 3 }, { uPlotCtor: fakeCtor });

    chart.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);

    expect(() => chart.destroy()).not.toThrow();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('constructs the uPlot ctor once, passing the mount element through', () => {
    const { fakeCtor } = makeFake();
    createChart(mount, { maxPoints: 3 }, { uPlotCtor: fakeCtor });

    expect(fakeCtor).toHaveBeenCalledTimes(1);
    const args = fakeCtor.mock.calls[0];
    expect(args[2]).toBe(mount);
  });

  it('is headless-safe: works without an injected ctor and without globalThis.uPlot', () => {
    expect((globalThis as any).uPlot).toBeUndefined();

    const chart = createChart(mount, { maxPoints: 2 });

    expect(() => {
      chart.push(1, 10);
      chart.push(2, 20);
      chart.push(3, 30);
    }).not.toThrow();

    expect(chart.size()).toBe(2);

    expect(() => chart.reset()).not.toThrow();
    expect(chart.size()).toBe(0);
  });

  // SPEC 0020 §5.1: width/height become optional (defaults 400/120 unchanged) so the
  // telemetry-advanced "Ampliar" modal can mount the same chart at 600x300. The 6 tests
  // above do not inspect uOpts.width/height, so they stay green untouched by this addition.
  it('SPEC 0020 §5.1: defaults width/height to 400/120 when omitted (no behavior change)', () => {
    const { fakeCtor } = makeFake();
    createChart(mount, {}, { uPlotCtor: fakeCtor });

    const uOpts = fakeCtor.mock.calls[0][0];
    expect(uOpts.width).toBe(400);
    expect(uOpts.height).toBe(120);
  });

  it('SPEC 0020 §5.1: passes a custom width/height through to the uPlot ctor (modal size 600x300)', () => {
    const { fakeCtor } = makeFake();
    createChart(mount, { width: 600, height: 300 }, { uPlotCtor: fakeCtor });

    const uOpts = fakeCtor.mock.calls[0][0];
    expect(uOpts.width).toBe(600);
    expect(uOpts.height).toBe(300);
  });
});
