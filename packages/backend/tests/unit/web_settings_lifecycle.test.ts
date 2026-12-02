import { mountSettings } from '../../public/js/views/settings.js';
import { ApiError } from '../../public/js/api_client.js';

/** Build the §5 index.html `#ajustes` DOM fixture mountSettings expects (SPEC 0021 contract). */
function buildRoot(): HTMLElement {
  const root = document.createElement('section');
  root.id = 'ajustes';
  root.className = 'view';
  root.innerHTML = `
    <div class="discovery-panel">
      <div class="discovery-controls">
        <button type="button" class="btn primary" id="discovery-start">Iniciar descubrimiento</button>
        <button type="button" class="btn" id="discovery-copy" hidden>Copiar listado (JSON)</button>
      </div>
      <div class="discovery-progress" id="discovery-progress" hidden>
        <div class="progress-track"><span class="progress-fill" id="discovery-progress-fill"></span></div>
        <span class="progress-label mono" id="discovery-progress-label">0 / 0</span>
      </div>
      <div class="discovery-log" id="discovery-log" role="log" aria-live="polite"></div>
      <table class="pid-table">
        <tbody id="discovery-results-body"></tbody>
      </table>
    </div>
  `;
  return root;
}

const DONE_REPORT = {
  vehicleId: 'ibiza-6f',
  ecuAddress: '7E0',
  codes: [
    { kind: 'DID', id: '0093', ecuAddress: '7E0', status: 'SUPPORTED' },
    { kind: 'DID', id: '00FF', ecuAddress: '7E0', status: 'NOT_SUPPORTED' },
    { kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'SUPPORTED' },
  ],
  stats: { scanned: 256, supported: 3, locked: 0, inconclusive: 0 },
};

describe('mountSettings (SPEC 0021 §7.6, RF5, CA5 — polling stops itself when running:false)', () => {
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('CA5 oracle: polling ticks while running, then self-stops once running:false; dispose is idempotent', async () => {
    jest.useFakeTimers();
    const start = jest.fn().mockResolvedValue({ runId: 'run-1' });
    const running = { running: true, scanned: 10, total: 256, found: 1, report: null, error: null };
    const done = { running: false, scanned: 256, total: 256, found: 3, report: DONE_REPORT, error: null };
    const getStatus = jest.fn().mockResolvedValueOnce(running).mockResolvedValue(done);

    const root = buildRoot();
    const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });

    (root.querySelector('#discovery-start') as HTMLButtonElement).click();
    await Promise.resolve(); // let start() resolve and poller.start() run

    await jest.advanceTimersByTimeAsync(1000); // tick 1 -> running snapshot

    await jest.advanceTimersByTimeAsync(1000); // tick 2 -> done snapshot -> poller.stop()

    const callsAfterStop = getStatus.mock.calls.length;
    expect(callsAfterStop).toBeGreaterThanOrEqual(2);

    await jest.advanceTimersByTimeAsync(5000);
    expect(getStatus.mock.calls.length).toBe(callsAfterStop); // CA5: no further polling

    expect(root.querySelector('#discovery-results-body')?.querySelectorAll('tr').length).toBe(
      DONE_REPORT.codes.length
    );

    expect(() => handle.dispose()).not.toThrow();
    handle.dispose(); // idempotent, second call is a no-op
  });

  it('re-enables the start button and restores its label once the scan finishes', async () => {
    jest.useFakeTimers();
    const start = jest.fn().mockResolvedValue({ runId: 'run-1' });
    const done = { running: false, scanned: 256, total: 256, found: 3, report: DONE_REPORT, error: null };
    const getStatus = jest.fn().mockResolvedValue(done);

    const root = buildRoot();
    const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });
    const startBtn = root.querySelector('#discovery-start') as HTMLButtonElement;

    startBtn.click();
    await Promise.resolve();
    expect(startBtn.disabled).toBe(true);

    await jest.advanceTimersByTimeAsync(1000);

    expect(startBtn.disabled).toBe(false);
    expect(startBtn.textContent).toBe('Volver a escanear');
    expect((root.querySelector('#discovery-copy') as HTMLButtonElement).hidden).toBe(false);

    handle.dispose();
  });

  it('a 409 from startDiscovery (scan already running) is swallowed: polling still starts instead of aborting', async () => {
    jest.useFakeTimers();
    const start = jest.fn().mockRejectedValue(new ApiError(409, 'discovery already running'));
    const running = { running: true, scanned: 50, total: 256, found: 0, report: null, error: null };
    const done = { running: false, scanned: 256, total: 256, found: 3, report: DONE_REPORT, error: null };
    const getStatus = jest.fn().mockResolvedValueOnce(running).mockResolvedValue(done);

    const root = buildRoot();
    const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });

    (root.querySelector('#discovery-start') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve(); // let the rejected start() settle

    await jest.advanceTimersByTimeAsync(1000);

    expect(getStatus).toHaveBeenCalled(); // polling proceeded despite the 409

    await jest.advanceTimersByTimeAsync(1000);

    handle.dispose();
  });

  it('a non-409 rejection from startDiscovery re-enables the button and never starts polling', async () => {
    jest.useFakeTimers();
    const start = jest.fn().mockRejectedValue(new Error('network down'));
    const getStatus = jest.fn().mockResolvedValue({ running: false, scanned: 0, total: 0, found: 0, report: null, error: null });

    const root = buildRoot();
    const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });
    const startBtn = root.querySelector('#discovery-start') as HTMLButtonElement;

    startBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(startBtn.disabled).toBe(false); // re-enabled, not stuck in "Escaneando…"

    await jest.advanceTimersByTimeAsync(5000);
    expect(getStatus).not.toHaveBeenCalled(); // never started polling for a failed start()

    handle.dispose();
  });

  it('dispose() before ever starting a scan is safe and does not throw', () => {
    const root = buildRoot();
    const handle = mountSettings(root, {
      startDiscovery: jest.fn(),
      getDiscoveryStatus: jest.fn(),
      intervalMs: 1000,
    });
    expect(() => handle.dispose()).not.toThrow();
  });

  it('clicking "Copiar listado" after a finished scan copies the last report via navigator.clipboard', async () => {
    jest.useFakeTimers();
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(global.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
      writable: true,
    });

    const start = jest.fn().mockResolvedValue({ runId: 'run-1' });
    const done = { running: false, scanned: 256, total: 256, found: 3, report: DONE_REPORT, error: null };
    const getStatus = jest.fn().mockResolvedValue(done);

    const root = buildRoot();
    const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });

    (root.querySelector('#discovery-start') as HTMLButtonElement).click();
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(1000);

    (root.querySelector('#discovery-copy') as HTMLButtonElement).click();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith(JSON.stringify(DONE_REPORT.codes, null, 2));

    handle.dispose();
  });
});
