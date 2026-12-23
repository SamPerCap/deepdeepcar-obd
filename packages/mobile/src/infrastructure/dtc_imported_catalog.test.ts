import { describeDtc, dtcCatalogSchema, needsBrand } from './dtc_catalog_loader';
import { findImportedDtc, importedDtcCodes, importedTable, type ImportedTableName } from './dtc_imported_catalog';
import ownCatalog from './dtc_catalog.json';
import { decodeDtcBytes, encodeDtc } from '@/core/value_objects/dtc';

const dtc = (code: string) => decodeDtcBytes(...encodeDtc(code));
const TABLES: readonly ImportedTableName[] = ['generic', 'vag'];

/** Words that only show up in untranslated (English or German) text; none is a Spanish word. */
const UNTRANSLATED =
  /\b(the|of|and|or|to|with|low|high|open|short|circuit|sensor bank|voltage|control module|performance|range|intermittent|malfunction|failure|fault|valve|pump|switch|signal|output|input|request|lost|invalid|und|oder|Sensor\w*fehler|Kurzschluss|Spannung|zu|nicht)\b/;
const BROKEN = /%|Ã|Â|\uFFFD|\{|\}|\bundefined\b|\bnull\b|\s{2}|\.\.$|:\s*:|:\s*\./;

describe('imported fault tables (SPEC 0086)', () => {
  it.each(TABLES)('every %s code composes to clean Spanish', (name) => {
    const codes = importedDtcCodes(name);
    expect(codes.length).toBeGreaterThan(name === 'generic' ? 9000 : 600);
    expect(new Set(codes).size).toBe(codes.length);
    const bad: string[] = [];
    for (const code of codes) {
      const info = findImportedDtc(name, code)!;
      const text = info.description;
      const ok =
        /^[PCBU][0-3][0-9A-F]{3}$/.test(code) &&
        ['low', 'medium', 'high'].includes(info.severity) &&
        text.length >= 10 &&
        /^[A-ZÁÉÍÓÚÑ0-9«(]/.test(text) &&
        text.endsWith('.') &&
        !BROKEN.test(text) &&
        !UNTRANSLATED.test(text.replace('Plug and Charge', ''));  // a feature name
      if (!ok) bad.push(`${code} ${text}`);
    }
    expect(bad).toEqual([]);
  });

  it('carries the MIT notice inside the app', () => {
    for (const name of TABLES) expect(importedTable(name).license).toMatch(/MIT[\s\S]*SenseiIssei/);
  });

  it('keeps generic and Volkswagen codes apart', () => {
    const generic = new Set(importedDtcCodes('generic'));
    expect(importedDtcCodes('vag').filter((c) => generic.has(c))).toEqual([]);
  });

  it('an own entry wins over an imported one', () => {
    const own = dtcCatalogSchema.parse(ownCatalog).entries;
    expect(own.some((e) => findImportedDtc('generic', e.code))).toBe(true);
    for (const e of own) {
      expect(describeDtc(dtc(e.code), { vag: true })).toMatchObject({ description: e.description, severity: e.severity, known: true });
    }
  });

  it('describes a Volkswagen code only for a car of that group', () => {
    const code = importedDtcCodes('vag').find((c) => c.startsWith('P1'))!;
    expect(needsBrand(dtc(code))).toBe(true);
    expect(describeDtc(dtc(code), { vag: true }).known).toBe(true);
    expect(describeDtc(dtc(code), { vag: false }).description).toContain('Sin descripción detallada');
    expect(describeDtc(dtc(code)).known).toBe(false);
  });

  it('needs no brand for own, generic or unknown codes', () => {
    expect(needsBrand(dtc('P0301'))).toBe(false);
    expect(needsBrand(dtc(importedDtcCodes('generic')[0]))).toBe(false);
    expect(needsBrand(dtc('P1FFF'))).toBe(false);
  });

  it('marks single-source texts and keeps unknown codes without one', () => {
    const marks = importedDtcCodes('generic').map((c) => findImportedDtc('generic', c)!.singleSource);
    expect(marks.filter(Boolean).length).toBeGreaterThan(5000);
    expect(marks.filter((m) => !m).length).toBeGreaterThan(3000);
    expect(describeDtc(dtc('P1FFF'), { vag: true })).toMatchObject({ known: false, severity: 'unknown' });
  });
});
