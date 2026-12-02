import {
  STATUS_LABELS,
  UNKNOWN_CODE_NAME,
  UNKNOWN_CODE_UNIT,
  codeName,
  codeUnit,
  formatCodeId,
  renderResultRow,
  renderResultsBody,
  progressPercent,
  statusLogLine,
  copyReport,
} from '../../public/js/views/settings.js';

/** @typedef {import('../../public/js/api_client.js').DiscoveredCodeDTO} DiscoveredCodeDTO */

/** Sample report.codes fixture used across CA4 (§7.3 oracle, SPEC 0021 contract). */
const SAMPLE_CODES = [
  { kind: 'DID', id: '0093', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0x18] },
  { kind: 'DID', id: '00FF', ecuAddress: '7E0', status: 'NOT_SUPPORTED' },
  { kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 2 },
];

describe('STATUS_LABELS / UNKNOWN_CODE_NAME / UNKNOWN_CODE_UNIT (SPEC 0021 §7.1)', () => {
  it('STATUS_LABELS has the exact literal texts for the 5 discovery statuses', () => {
    expect(STATUS_LABELS).toEqual({
      SUPPORTED: 'Soportado',
      NOT_SUPPORTED: 'No soportado',
      LOCKED: 'Bloqueado',
      NEGATIVE: 'Negativo',
      INCONCLUSIVE: 'Inconcluso',
    });
  });

  it('UNKNOWN_CODE_NAME / UNKNOWN_CODE_UNIT are the exact RF7 fallback texts', () => {
    expect(UNKNOWN_CODE_NAME).toBe('Específico del fabricante');
    expect(UNKNOWN_CODE_UNIT).toBe('—');
  });
});

describe('codeName / codeUnit / formatCodeId (SPEC 0021 §7.2, RF7, CA4 oracle)', () => {
  it('a mapped DID (0093 -> IDE00193) resolves the real catalog name/unit; formatCodeId is the raw hex', () => {
    const code = { kind: 'DID', id: '0093', ecuAddress: '7E0', status: 'SUPPORTED' };
    expect(codeName(code)).toBe('Presión Refrigerante HVAC');
    expect(codeUnit(code)).toBe('bar');
    expect(formatCodeId(code)).toBe('0093');
  });

  it('the other mapped DID (0001 -> IDE00201) also resolves to its real catalog name/unit', () => {
    const code = { kind: 'DID', id: '0001', ecuAddress: '7E0', status: 'SUPPORTED' };
    expect(codeName(code)).toBe('Corriente N280 Compresor');
    expect(codeUnit(code)).toBe('mA');
  });

  it('an unmapped DID falls back to "Específico del fabricante" / "—"', () => {
    const code = { kind: 'DID', id: '00FF', ecuAddress: '7E0', status: 'NOT_SUPPORTED' };
    expect(codeName(code)).toBe('Específico del fabricante');
    expect(codeUnit(code)).toBe('—');
  });

  it('a PID is never resolved via the DID map (always "Específico del fabricante"); formatCodeId appends "h"', () => {
    const code = { kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'SUPPORTED' };
    expect(codeName(code)).toBe('Específico del fabricante');
    expect(codeUnit(code)).toBe('—');
    expect(formatCodeId(code)).toBe('0Ch');
  });
});

describe('renderResultRow / renderResultsBody (SPEC 0021 §7.3, RF7, CA4)', () => {
  it('CA4 oracle: renders exactly one <tr> per code, in array order, with the right cells/badges', () => {
    const body = renderResultsBody(SAMPLE_CODES as any);
    expect(body.tagName).toBe('TBODY');
    expect(body.id).toBe('discovery-results-body');

    const rows = body.querySelectorAll('tr');
    expect(rows.length).toBe(3);

    const [didSupported, didUnknown, pidRow] = Array.from(rows) as HTMLTableRowElement[];

    expect(didSupported.querySelector('.pid-code')?.textContent).toBe('0093');
    expect(didSupported.querySelector('.pid-name')?.textContent).toBe('Presión Refrigerante HVAC');
    expect(didSupported.querySelector('.pid-unit')?.textContent).toBe('bar');
    const badgeSupported = didSupported.querySelector('.pid-badge');
    expect(badgeSupported?.classList.contains('status-supported')).toBe(true);
    expect(badgeSupported?.textContent).toBe('Soportado');

    expect(didUnknown.querySelector('.pid-code')?.textContent).toBe('00FF');
    expect(didUnknown.querySelector('.pid-name')?.textContent).toBe('Específico del fabricante');
    expect(didUnknown.querySelector('.pid-unit')?.textContent).toBe('—');
    const badgeUnknown = didUnknown.querySelector('.pid-badge');
    expect(badgeUnknown?.classList.contains('status-not-supported')).toBe(true);
    expect(badgeUnknown?.textContent).toBe('No soportado');

    expect(pidRow.querySelector('.pid-code')?.textContent).toBe('0Ch');
    expect(pidRow.querySelector('.pid-name')?.textContent).toBe('Específico del fabricante');
  });

  it('renderResultRow tags the row with data-kind/data-id and the .pid-row class', () => {
    const row = renderResultRow({ kind: 'DID', id: '0093', ecuAddress: '7E0', status: 'SUPPORTED' } as any);
    expect(row.classList.contains('pid-row')).toBe(true);
    expect(row.dataset.kind).toBe('DID');
    expect(row.dataset.id).toBe('0093');
  });

  it('an empty codes array yields an empty tbody, never throws', () => {
    expect(() => renderResultsBody([])).not.toThrow();
    expect(renderResultsBody([]).querySelectorAll('tr').length).toBe(0);
  });

  it('an unrecognized status falls back to the raw status string as the badge text (OCP-safe)', () => {
    const row = renderResultRow({ kind: 'DID', id: '00FF', ecuAddress: '7E0', status: 'WEIRD' } as any);
    expect(row.querySelector('.pid-badge')?.textContent).toBe('WEIRD');
  });
});

describe('progressPercent (SPEC 0021 §7.4, RF5)', () => {
  it('total<=0 always yields 0 (avoids division by zero / NaN)', () => {
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(5, 0)).toBe(0);
    expect(progressPercent(0, -1)).toBe(0);
  });

  it('computes the exact percentage for a partial scan', () => {
    expect(progressPercent(128, 256)).toBe(50);
  });

  it('clamps to 100 even if scanned overshoots total', () => {
    expect(progressPercent(300, 256)).toBe(100);
  });

  it('a fully finished scan is exactly 100', () => {
    expect(progressPercent(256, 256)).toBe(100);
  });
});

describe('statusLogLine (SPEC 0021 §7.4, RF6 — aggregated log, not frame-by-frame)', () => {
  it('running snapshot: "Escaneados N/T · F encontrados"', () => {
    const snap = { running: true, scanned: 10, total: 256, found: 2, report: null, error: null };
    expect(statusLogLine(snap as any)).toBe('Escaneados 10/256 · 2 encontrados');
  });

  it('error snapshot takes priority and starts with "✗ Error:"', () => {
    const snap = { running: false, scanned: 5, total: 10, found: 0, report: null, error: 'conector caído' };
    expect(statusLogLine(snap as any).startsWith('✗ Error:')).toBe(true);
    expect(statusLogLine(snap as any)).toBe('✗ Error: conector caído');
  });

  it('finished snapshot (running:false, report present) reports found/total', () => {
    const snap = {
      running: false,
      scanned: 256,
      total: 256,
      found: 3,
      report: {
        vehicleId: 'ibiza-6f',
        ecuAddress: '7E0',
        codes: [],
        stats: { scanned: 256, supported: 3, locked: 0, inconclusive: 0 },
      },
      error: null,
    };
    expect(statusLogLine(snap as any)).toBe('✓ Descubrimiento completo — 3 soportados de 256 códigos');
  });
});

describe('copyReport (SPEC 0021 §7.5, RF8, CA6)', () => {
  const originalClipboard = (global.navigator as any).clipboard;

  afterEach(() => {
    Object.defineProperty(global.navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
      writable: true,
    });
  });

  it('CA6 oracle: writes report.codes as indented JSON to navigator.clipboard.writeText', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(global.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
      writable: true,
    });

    const report = {
      vehicleId: 'ibiza-6f',
      ecuAddress: '7E0',
      codes: SAMPLE_CODES,
      stats: { scanned: 130, supported: 2, locked: 0, inconclusive: 5 },
    };

    await copyReport(report as any);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(report.codes, null, 2));
  });

  it('is a safe no-op (resolves, never throws) when navigator.clipboard is unavailable', async () => {
    Object.defineProperty(global.navigator, 'clipboard', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const report = { vehicleId: 'ibiza-6f', ecuAddress: '7E0', codes: [], stats: { scanned: 0, supported: 0, locked: 0, inconclusive: 0 } };
    await expect(copyReport(report as any)).resolves.toBeUndefined();
  });
});
