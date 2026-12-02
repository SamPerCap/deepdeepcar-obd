/** SPEC 0053 — HTML del informe: secciones, escape, VIN parcial y descargos. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));

import fc from 'fast-check';
import { buildReportHtml, escapeHtml, hasReportContent, maskVin } from './report_html';
import { PRE_ITV_DISCLAIMER } from '@/application/services/pre_itv_service';
import { DTC_DISCLAIMER } from '@/lib/health_view';
import type { HealthReportData } from '@/store/health_report_store';

const empty: HealthReportData = { dtc: null, preItv: null, usedCar: null, health: null, drift: null };
const VIN = 'WVWZZZ1KZAM700000';

describe('report_html', () => {
  it('escapeHtml: ningún string produce etiquetas sin escapar (fast-check)', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(escapeHtml(s)).not.toMatch(/[<>"']/);
      })
    );
  });

  it('maskVin deja fabricante + últimos 4', () => {
    expect(maskVin(VIN)).toBe('WVW**********0000');
    expect(maskVin(null)).toBe('no disponible');
  });

  it('sin datos no hay contenido', () => {
    expect(hasReportContent(empty)).toBe(false);
  });

  it('incluye solo las secciones hechas, con descargos, VIN parcial y texto escapado', () => {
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

  it('cada fila lleva palabra e icono de estado, no solo color (UI paso 5b)', () => {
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

  it('averías sin códigos con modos sin respuesta: No disponible, nunca Correcto', () => {
    const html = buildReportHtml({ ...empty, dtc: { dtcs: [], freezeFrame: null, errors: [{ mode: '03', error: 'NO DATA' }] } });
    expect(html).toContain('No se pudieron leer todas las averías');
    expect(html).toContain('No disponible');
    expect(html).not.toContain('Correcto');
  });

  it('averías sin códigos y lectura completa: Correcto', () => {
    const html = buildReportHtml({ ...empty, dtc: { dtcs: [], freezeFrame: null, errors: [] } });
    expect(html).toContain('✓ Correcto');
  });
});
