/** SPEC 0053 — report HTML: sections, escaping, partial VIN and disclaimers. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));

import fc from 'fast-check';
import { buildReportHtml, escapeHtml, hasReportContent, maskVin } from './report_html';
import { PRE_ITV_DISCLAIMER } from '@/application/services/pre_itv_service';
import { DTC_DISCLAIMER } from '@/lib/health_view';
import type { HealthReportData } from '@/store/health_report_store';

const empty: HealthReportData = { dtc: null, preItv: null, usedCar: null, health: null, drift: null };
const VIN = 'WVWZZZ1KZAM700000';

describe('report_html', () => {
  it('escapeHtml: no string produces unescaped tags (fast-check)', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(escapeHtml(s)).not.toMatch(/[<>"']/);
      })
    );
  });

  it('maskVin leaves manufacturer + last 4', () => {
    expect(maskVin(VIN)).toBe('WVW**********0000');
    expect(maskVin(null)).toBe('no disponible');
  });

  it('without data there is no content', () => {
    expect(hasReportContent(empty)).toBe(false);
  });

  it('includes only the sections done, with disclaimers, partial VIN and escaped text', () => {
    const data: HealthReportData = {
      ...empty,
      preItv: { verdict: 'amber', checks: [{ id: 'monitors', traffic: 'amber', message: 'Catalizador <incompleto>' }], readiness: { milOn: false, dtcCount: 0, compressionIgnition: false, monitors: [] }, dtc: { dtcs: [], freezeFrame: null, errors: [] } },
      usedCar: { verdict: 'green', checks: [], counters: { warmUpsSinceClear: 100, kmSinceClear: 5000, kmWithMil: 0, minutesWithMil: 0, minutesSinceClear: null }, vin: VIN },
      dtc: { dtcs: [{ code: 'P0301', status: 'stored', description: 'Fallos de encendido en el cilindro 1.', severity: 'high', known: true, system: 'P', generic: true }], freezeFrame: null, errors: [] }
    };
    const html = buildReportHtml(data, new Date('2026-11-28T10:00:00Z'));
    expect(hasReportContent(data)).toBe(true);
    expect(html).toContain('<h2>Pre-ITV</h2>');
    expect(html).toContain('<h2>Averías (DTC)</h2>');
    expect(html).not.toContain('<h2>Chequeo de salud</h2>');
    expect(html).toContain('Catalizador &lt;incompleto&gt;');
    expect(html).toContain(escapeHtml(PRE_ITV_DISCLAIMER));
    expect(html).toContain(escapeHtml(DTC_DISCLAIMER));
    expect(html).toContain('WVW**********0000');
    expect(html).not.toContain(VIN);
    expect(html).toContain('2026-11-28');
    expect(html).not.toContain('T10:00');
  });

  it('each row carries a word and a state icon, not only color (UI step 5b)', () => {
    const html = buildReportHtml({
      ...empty,
      health: { verdict: 'grey', sampleCount: 10, checks: [
        { id: 'batteryRest', label: 'Batería', traffic: 'green', message: 'ok', measured: 12.6 },
        { id: 'charging', label: 'Carga', traffic: 'grey', message: 'Sin lecturas', measured: null }
      ] }
    });
    expect(html).toContain('✓ Correcto');
    expect(html).toContain('? No disponible');
  });

  it('faults without codes with unanswered modes: No disponible, never Correcto', () => {
    const html = buildReportHtml({ ...empty, dtc: { dtcs: [], freezeFrame: null, errors: [{ mode: '03', error: 'NO DATA' }] } });
    expect(html).toContain('No se pudieron leer todas las averías');
    expect(html).toContain('No disponible');
    expect(html).not.toContain('Correcto');
  });

  it('faults without codes and complete reading: Correcto', () => {
    const html = buildReportHtml({ ...empty, dtc: { dtcs: [], freezeFrame: null, errors: [] } });
    expect(html).toContain('✓ Correcto');
  });
});
