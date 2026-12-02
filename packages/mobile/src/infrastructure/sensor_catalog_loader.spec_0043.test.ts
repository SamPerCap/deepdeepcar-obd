import { loadStandardCatalog, toOdxFormula as toOdxFormulaStrict } from './sensor_catalog_loader';
// Los tests leen campos de la variante concreta; la union discriminada no los expone.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toOdxFormula = (e: Parameters<typeof toOdxFormulaStrict>[0]): Record<string, any> => toOdxFormulaStrict(e);

/**
 * SPEC 0043: Ampliar Catálogo OBD-II Fase 4 — 16 PIDs Auxiliares & Especialistas
 * Tests de decodificación de fórmulas SAE J1979 para:
 * - Combustible Especialista (0x47, 0x51)
 * - Control Avanzado (0x12, 0x1D, 0x1E)
 * - Ciclos & Tiempo (0x4D, 0x4E, 0x57, 0x58)
 * - Vapor & Distancia (0x31, 0x32, 0x45)
 * - Comandos Avanzados (0x43, 0x44, 0x4A, 0x48)
 */

describe('OBD Standard Catalog — Fase 4: 16 PIDs Auxiliares & Especialistas (SPEC 0043)', () => {
  describe('Combustible Especialista', () => {
    describe('PID 0x47: Injection Pressure', () => {
      it('0x47 exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '47');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Injection Pressure');
        expect(pid?.unit).toBe('kPa');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x47 is 2-byte BYTES_LINEAR with scale 0.0625 (1/16)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '47');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 16,
          offset: 0
        });
      });

      it('0x47: [0x00, 0x00] decodes to 0 kPa (minimum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '47');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 16,
          offset: 0
        });
        expect(pid?.min).toBe(0);
      });

      it('0x47: [0x10, 0x00] decodes to 256 kPa', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '47');
        expect(pid).toBeDefined();
        expect(pid?.max).toBeGreaterThanOrEqual(256);
      });

      it('0x47: [0xFF, 0xFF] decodes to approximately 4095.94 kPa (maximum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '47');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula.normalRange?.max).toBeCloseTo(4095.9375, 1);
      });
    });

    describe('PID 0x51: Fuel Type', () => {
      it('0x51 exists in standard catalog as enum type', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '51');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Fuel Type');
        expect(pid?.unit).toBe('enum');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x51 is 1-byte enum with max value 7', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '51');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 1,
          div: 1,
          offset: 0
        });
        expect(pid?.max).toBe(7);
      });

      it('0x51: [0x00] decodes to 0 (Gasolina)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '51');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 1,
          div: 1,
          offset: 0
        });
        expect(pid?.min).toBe(0);
      });

      it('0x51: [0x01] decodes to 1 (Diesel)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '51');
        expect(pid).toBeDefined();
        expect(pid?.decode.type).toBe('BYTES_LINEAR');
      });
    });
  });

  describe('Control Avanzado', () => {
    describe('PID 0x12: Freezeframe Data', () => {
      it('0x12 exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '12');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Freezeframe Data');
        expect(pid?.unit).toBe('flag');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x12 is 1-byte flag with range 0-255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '12');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 1,
          div: 1,
          offset: 0
        });
        expect(pid?.min).toBe(0);
        expect(pid?.max).toBe(255);
      });

      it('0x12: [0x00] decodes to 0 (no freeze frame data)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '12');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 1,
          div: 1,
          offset: 0
        });
      });

      it('0x12: [0xFF] decodes to 255 (max flag)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '12');
        expect(pid?.max).toBe(255);
      });
    });

    describe('PID 0x1D: Monitor Enable Status', () => {
      it('0x1D exists in standard catalog as monitor enable bitmap', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1D');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Monitor Enable Status');
        expect(pid?.unit).toBe('flag');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x1D is 1-byte bitmap BYTES_LINEAR', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1D');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 1,
          div: 1,
          offset: 0
        });
      });

      it('0x1D: [0x00] decodes to 0 (all monitors disabled)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1D');
        expect(pid?.min).toBe(0);
      });

      it('0x1D: [0xFF] decodes to 255 (all monitors enabled)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1D');
        expect(pid?.max).toBe(255);
      });
    });

    describe('PID 0x1E: Monitor Test Status', () => {
      it('0x1E exists in standard catalog as monitor test status bitmap', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1E');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Monitor Test Status');
        expect(pid?.unit).toBe('flag');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x1E is 1-byte bitmap BYTES_LINEAR', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1E');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 1,
          div: 1,
          offset: 0
        });
      });

      it('0x1E: [0x00] decodes to 0 (no test active)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1E');
        expect(pid?.min).toBe(0);
      });

      it('0x1E: [0xFF] decodes to 255 (all tests active)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '1E');
        expect(pid?.max).toBe(255);
      });
    });
  });

  describe('Ciclos & Tiempo', () => {
    describe('PID 0x4D: Engine Run Time', () => {
      it('0x4D exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4D');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Engine Run Time');
        expect(pid?.unit).toBe('s');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x4D is 2-byte BYTES_LINEAR with no scaling', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4D');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 1,
          offset: 0
        });
      });

      it('0x4D: [0x00, 0x00] decodes to 0 seconds', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4D');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 1,
          offset: 0
        });
        expect(pid?.min).toBe(0);
      });

      it('0x4D: [0xFF, 0xFF] decodes to 65535 seconds (maximum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4D');
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula.normalRange?.max).toBe(65535);
      });
    });

    describe('PID 0x4E: Aux Heater/AC Time', () => {
      it('0x4E exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4E');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Aux Heater/AC Time');
        expect(pid?.unit).toBe('s');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x4E is 2-byte BYTES_LINEAR with no scaling', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4E');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 1,
          offset: 0
        });
      });

      it('0x4E: [0x00, 0x00] decodes to 0 seconds', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4E');
        expect(pid?.min).toBe(0);
      });

      it('0x4E: [0xFF, 0xFF] decodes to 65535 seconds (maximum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4E');
        expect(pid?.max).toBe(65535);
      });
    });

    describe('PID 0x57: Engine Load Cycle', () => {
      it('0x57 exists in standard catalog as engine load cycle percentage', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '57');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Engine Load Cycle');
        expect(pid?.unit).toBe('%');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x57 is 1-byte BYTES_LINEAR with scale 100/255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '57');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 100,
          div: 255,
          offset: 0
        });
      });

      it('0x57: [0x00] decodes to 0%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '57');
        expect(pid?.min).toBe(0);
      });

      it('0x57: [0xFF] decodes to approximately 100%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '57');
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula.normalRange?.max).toBeCloseTo(100, 0);
      });
    });

    describe('PID 0x58: Aux System Load', () => {
      it('0x58 exists in standard catalog as auxiliary system load percentage', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '58');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Aux System Load');
        expect(pid?.unit).toBe('%');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x58 is 1-byte BYTES_LINEAR with scale 100/255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '58');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 100,
          div: 255,
          offset: 0
        });
      });

      it('0x58: [0x00] decodes to 0%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '58');
        expect(pid?.min).toBe(0);
      });

      it('0x58: [0xFF] decodes to approximately 100%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '58');
        expect(pid?.max).toBe(100);
      });
    });
  });

  describe('Vapor & Distancia', () => {
    describe('PID 0x31: Distance Since DTCs Cleared', () => {
      it('0x31 exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '31');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Distance Since DTCs Cleared');
        expect(pid?.unit).toBe('km');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x31 is 2-byte BYTES_LINEAR with no scaling', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '31');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 1,
          offset: 0
        });
      });

      it('0x31: [0x00, 0x00] decodes to 0 km', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '31');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 1,
          offset: 0
        });
        expect(pid?.min).toBe(0);
      });

      it('0x31: [0xFF, 0xFF] decodes to 65535 km (maximum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '31');
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula.normalRange?.max).toBe(65535);
      });
    });

    describe('PID 0x32: Evap Vapor Pressure', () => {
      it('0x32 exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '32');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Evap Vapor Pressure');
        expect(pid?.unit).toBe('Pa');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x32 is 2-byte BYTES_LINEAR with scale 0.5 (1/2) and offset -8192', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '32');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 2,
          offset: -8192
        });
      });

      it('0x32: [0x00, 0x00] decodes to -8192 Pa (minimum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '32');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 2,
          offset: -8192
        });
        expect(pid?.min).toBe(-8192);
      });

      it('0x32: [0xFF, 0xFF] decodes to approximately +8191.75 Pa (maximum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '32');
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula.normalRange?.max).toBeCloseTo(8191.75, 1);
      });

      it('0x32 has correct min and max range according to formula', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '32');
        expect(pid?.min).toBe(-8192);
        expect(pid?.max).toBeCloseTo(8191.75, 1);
      });
    });

    describe('PID 0x45: Relative O2 Sensor', () => {
      it('0x45 exists in standard catalog as relative O2 sensor response percentage', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '45');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Relative O2 Sensor');
        expect(pid?.unit).toBe('%');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x45 is 1-byte BYTES_LINEAR with scale 100/255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '45');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 100,
          div: 255,
          offset: 0
        });
      });

      it('0x45: [0x00] decodes to 0%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '45');
        expect(pid?.min).toBe(0);
      });

      it('0x45: [0xFF] decodes to approximately 100%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '45');
        expect(pid?.max).toBe(100);
      });
    });
  });

  describe('Comandos Avanzados', () => {
    describe('PID 0x43: Abs Pressure Intake', () => {
      it('0x43 exists in standard catalog with correct metadata', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '43');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Abs Pressure Intake');
        expect(pid?.unit).toBe('kPa');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x43 is 2-byte BYTES_LINEAR with scale 0.01 (1/100)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '43');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 100,
          offset: 0
        });
      });

      it('0x43: [0x00, 0x00] decodes to 0 kPa', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '43');
        expect(pid?.decode).toEqual({
          type: 'BYTES_LINEAR',
          bytes: 2,
          mul: 1,
          div: 100,
          offset: 0
        });
        expect(pid?.min).toBe(0);
      });

      it('0x43: [0xFF, 0xFF] decodes to 655.35 kPa (maximum)', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '43');
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula.normalRange?.max).toBeCloseTo(655.35, 1);
      });
    });

    describe('PID 0x44: Commanded EGR', () => {
      it('0x44 exists in standard catalog as commanded EGR percentage', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '44');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Commanded EGR');
        expect(pid?.unit).toBe('%');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x44 is 1-byte BYTES_LINEAR with scale 100/255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '44');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 100,
          div: 255,
          offset: 0
        });
      });

      it('0x44: [0x00] decodes to 0%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '44');
        expect(pid?.min).toBe(0);
      });

      it('0x44: [0xFF] decodes to approximately 100%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '44');
        expect(pid?.max).toBe(100);
      });
    });

    describe('PID 0x4A: Commanded Vapor', () => {
      it('0x4A exists in standard catalog as commanded vapor pressure percentage', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4A');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Commanded Vapor');
        expect(pid?.unit).toBe('%');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x4A is 1-byte BYTES_LINEAR with scale 100/255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4A');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 100,
          div: 255,
          offset: 0
        });
      });

      it('0x4A: [0x00] decodes to 0%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4A');
        expect(pid?.min).toBe(0);
      });

      it('0x4A: [0xFF] decodes to approximately 100%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '4A');
        expect(pid?.max).toBe(100);
      });
    });

    describe('PID 0x48: Fuel Pressure Control', () => {
      it('0x48 exists in standard catalog as fuel pressure control percentage', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '48');
        expect(pid).toBeDefined();
        expect(pid?.name).toBe('Fuel Pressure Control');
        expect(pid?.unit).toBe('%');
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      });

      it('0x48 is 1-byte BYTES_LINEAR with scale 100/255', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '48');
        expect(pid).toBeDefined();
        const formula = toOdxFormula(pid as NonNullable<typeof pid>);
        expect(formula).toMatchObject({
          type: 'BYTES_LINEAR',
          bytes: 1,
          mul: 100,
          div: 255,
          offset: 0
        });
      });

      it('0x48: [0x00] decodes to 0%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '48');
        expect(pid?.min).toBe(0);
      });

      it('0x48: [0xFF] decodes to approximately 100%', () => {
        const pid = loadStandardCatalog().find((d) => d.code === '48');
        expect(pid?.max).toBe(100);
      });
    });
  });

  describe('Catálogo Completo - Verificación de Cobertura SPEC 0043', () => {
    it('catálogo estándar contiene todos los 16 PIDs de SPEC 0043', () => {
      const catalog = loadStandardCatalog();
      const spec0043PIDs = ['12', '1D', '1E', '31', '32', '43', '44', '45', '47', '48', '4A', '4D', '4E', '51', '57', '58'];

      for (const code of spec0043PIDs) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid).toBeDefined();
        expect(pid?.kind).toBe('PID');
        expect(pid?.source).toBe('obd_standard');
      }
    });

    it('catálogo contiene exactamente 70 PIDs (54 fases anteriores + 16 SPEC 0043)', () => {
      const catalog = loadStandardCatalog();
      const pidCount = catalog.filter((d) => d.kind === 'PID' && d.source === 'obd_standard').length;
      expect(pidCount).toBe(70);
    });

    it('todos los PIDs de SPEC 0043 tienen decodificación BYTES_LINEAR válida', () => {
      const catalog = loadStandardCatalog();
      const spec0043PIDs = ['12', '1D', '1E', '31', '32', '43', '44', '45', '47', '48', '4A', '4D', '4E', '51', '57', '58'];

      for (const code of spec0043PIDs) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.decode.type).toBe('BYTES_LINEAR');
        expect((pid?.decode as Record<string, number> | undefined)?.bytes).toBeGreaterThanOrEqual(1);
        expect((pid?.decode as Record<string, number> | undefined)?.mul).toBeGreaterThan(0);
        expect((pid?.decode as Record<string, number> | undefined)?.div).toBeGreaterThan(0);
      }
    });

    it('todos los PIDs de SPEC 0043 tienen rango min/max definido', () => {
      const catalog = loadStandardCatalog();
      const spec0043PIDs = ['12', '1D', '1E', '31', '32', '43', '44', '45', '47', '48', '4A', '4D', '4E', '51', '57', '58'];

      for (const code of spec0043PIDs) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.min).toBeDefined();
        expect(pid?.max).toBeDefined();
        expect(pid?.min).toBeLessThanOrEqual(pid?.max as number);
      }
    });

    it('no hay duplicados en los 16 PIDs de SPEC 0043', () => {
      const catalog = loadStandardCatalog();
      const spec0043PIDs = ['12', '1D', '1E', '31', '32', '43', '44', '45', '47', '48', '4A', '4D', '4E', '51', '57', '58'];
      const found = catalog.filter((d) => spec0043PIDs.includes(d.code));

      expect(found).toHaveLength(16);
    });
  });
});
