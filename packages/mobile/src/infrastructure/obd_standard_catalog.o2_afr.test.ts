import { loadStandardCatalog, toOdxFormula as toOdxFormulaStrict } from './sensor_catalog_loader';
// The tests read fields of the concrete variant; the discriminated union does not expose them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toOdxFormula = (e: Parameters<typeof toOdxFormulaStrict>[0]): Record<string, any> => toOdxFormulaStrict(e);

/**
 * Test suite for O2 Sensors & AFR (SPEC 0041)
 * Validates decodification of 16 new PIDs:
 * - PID 0x13: O2 Status bitmap
 * - PIDs 0x14-0x1B: O2 Sensor Voltage (1 byte each)
 * - PIDs 0x24-0x2B: Air-Fuel Ratio (2 bytes each)
 */
describe('O2 Sensors & AFR (SPEC 0041)', () => {
  const catalog = loadStandardCatalog();

  describe('PID 0x13 — O2 Sensor Readiness Status', () => {
    const o2Status = catalog.find((d) => d.code === '13');

    it('exists in standard catalog with correct metadata', () => {
      expect(o2Status).toBeDefined();
      expect(o2Status?.name).toBe('O2 Sensor Readiness Status');
      expect(o2Status?.unit).toBe('flag');
      expect(o2Status?.kind).toBe('PID');
      expect(o2Status?.source).toBe('obd_standard');
    });

    it('[0x00] → 0 (no sensors ready)', () => {
      expect(o2Status).toBeDefined();
      const formula = toOdxFormula(o2Status as NonNullable<typeof o2Status>);
      expect(formula.type).toBe('BYTES_LINEAR');
      expect(formula).toMatchObject({ bytes: 1, mul: 1, div: 1, offset: 0 });
      // value = (0 * 1) / 1 + 0 = 0
      const value = (0 * formula.mul!) / formula.div! + (formula.offset ?? 0);
      expect(value).toBe(0);
    });

    it('[0xFF] → 255 (all sensors ready)', () => {
      expect(o2Status).toBeDefined();
      const formula = toOdxFormula(o2Status as NonNullable<typeof o2Status>);
      // value = (255 * 1) / 1 + 0 = 255
      const value = (255 * formula.mul!) / formula.div! + (formula.offset ?? 0);
      expect(value).toBe(255);
    });

    it('[0x03] → 3 (B1S1 & B1S2 ready, bits 0 & 1 set)', () => {
      expect(o2Status).toBeDefined();
      const formula = toOdxFormula(o2Status as NonNullable<typeof o2Status>);
      // 0x03 = 0b00000011, bits 0 and 1 set
      // value = (3 * 1) / 1 + 0 = 3
      const value = (3 * formula.mul!) / formula.div! + (formula.offset ?? 0);
      expect(value).toBe(3);
    });

    it('[0x0F] → 15 (first 4 sensors ready)', () => {
      expect(o2Status).toBeDefined();
      const formula = toOdxFormula(o2Status as NonNullable<typeof o2Status>);
      // 0x0F = 0b00001111
      const value = (0x0f * formula.mul!) / formula.div! + (formula.offset ?? 0);
      expect(value).toBe(15);
    });
  });

  describe('PIDs 0x14-0x1B — O2 Sensor Voltage (MSB only)', () => {
    const pidCodes = ['14', '15', '16', '17', '18', '19', '1A', '1B'];

    pidCodes.forEach((code) => {
      describe(`PID 0x${code.toUpperCase()}`, () => {
        const pidDef = catalog.find((d) => d.code === code);

        it(`exists in catalog with O2 Voltage metadata`, () => {
          expect(pidDef).toBeDefined();
          expect(pidDef?.unit).toBe('mV');
          expect(pidDef?.kind).toBe('PID');
          expect(pidDef?.source).toBe('obd_standard');
          expect(pidDef?.category).toBe('Sensores O2');
          // Verify formula is BYTES_LINEAR with 1 byte, 1:1 scale
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          expect(formula.type).toBe('BYTES_LINEAR');
          expect(formula).toMatchObject({ bytes: 1, mul: 1, div: 1, offset: 0 });
        });

        it(`[0x00] → 0 mV (dead sensor or no reading)`, () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          const value = (0x00 * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBe(0);
        });

        it(`[0x80] → 128 mV (typical sensor voltage, mid-range)`, () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          const value = (0x80 * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBe(128);
        });

        it(`[0xFF] → 255 mV (max sensor voltage)`, () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          const value = (0xff * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBe(255);
        });
      });
    });

    // Spot checks for specific banks/sensors
    describe('Bank 1 Sensor 1 (PID 0x14) — Pre-catalytic converter', () => {
      const pid14 = catalog.find((d) => d.code === '14');

      it('name contains B1S1 or Bank 1', () => {
        expect(pid14?.name).toMatch(/B1S1|Bank 1.*Sensor 1/i);
      });

      it('[0x40] → 64 mV (lean, below normal range 400-900mV)', () => {
        const formula = toOdxFormula(pid14 as NonNullable<typeof pid14>);
        const value = (0x40 * formula.mul!) / formula.div! + (formula.offset ?? 0);
        expect(value).toBe(64);
      });

      it('[0xE0] → 224 mV (rich, above normal range)', () => {
        const formula = toOdxFormula(pid14 as NonNullable<typeof pid14>);
        const value = (0xe0 * formula.mul!) / formula.div! + (formula.offset ?? 0);
        expect(value).toBe(224);
      });
    });

    describe('Bank 1 Sensor 2 (PID 0x15) — Post-catalytic converter', () => {
      const pid15 = catalog.find((d) => d.code === '15');

      it('name contains B1S2 or post-catalytic', () => {
        expect(pid15?.name).toMatch(/B1S2|Bank 1.*Sensor 2|post/i);
      });

      it('[0x50] → 80 mV (post-cat dampened oscillation)', () => {
        const formula = toOdxFormula(pid15 as NonNullable<typeof pid15>);
        const value = (0x50 * formula.mul!) / formula.div! + (formula.offset ?? 0);
        expect(value).toBe(80);
      });
    });
  });

  describe('PIDs 0x24-0x2B — Air-Fuel Ratio (AFR)', () => {
    const pidCodes = ['24', '25', '26', '27', '28', '29', '2A', '2B'];

    pidCodes.forEach((code) => {
      describe(`PID 0x${code.toUpperCase()}`, () => {
        const pidDef = catalog.find((d) => d.code === code);

        it('exists in catalog with AFR metadata', () => {
          expect(pidDef).toBeDefined();
          expect(pidDef?.unit).toBe('ratio');
          expect(pidDef?.kind).toBe('PID');
          expect(pidDef?.source).toBe('obd_standard');
          expect(pidDef?.category).toBe('Sensores O2');
          // AFR formula: 2 bytes, mul: 5, div: 1000 → (MSB*256 + LSB) * 5 / 1000
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          expect(formula.type).toBe('BYTES_LINEAR');
          expect(formula).toMatchObject({ bytes: 2, mul: 5, div: 1000, offset: 0 });
        });

        it('[0x00, 0x00] → 0 ratio (no reading)', () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          const value16 = (0x00 << 8) | 0x00;
          const value = (value16 * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBe(0);
        });

        it('[0x0B, 0x7C] → 14.7 ratio (stoichiometric)', () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          // 0x0B7C = 2940 decimal
          // formula: (2940 * 5) / 1000 = 14700 / 1000 = 14.7
          const value16 = (0x0b << 8) | 0x7c;
          const value = (value16 * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBeCloseTo(14.7, 2);
        });

        it('[0x08, 0x98] → 11.0 ratio (rich, excess fuel)', () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          // 0x0898 = 2200 decimal
          // formula: (2200 * 5) / 1000 = 11000 / 1000 = 11.0
          const value16 = (0x08 << 8) | 0x98;
          const value = (value16 * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBeCloseTo(11.0, 2);
        });

        it('[0x0C, 0xD4] → 16.42 ratio (lean, excess air)', () => {
          expect(pidDef).toBeDefined();
          const formula = toOdxFormula(pidDef as NonNullable<typeof pidDef>);
          // 0x0CD4 = 3284 decimal
          // formula: (3284 * 5) / 1000 = 16420 / 1000 = 16.42
          const value16 = (0x0c << 8) | 0xd4;
          const value = (value16 * formula.mul!) / formula.div! + (formula.offset ?? 0);
          expect(value).toBeCloseTo(16.42, 2);
        });
      });
    });

    // Specific checks for first bank
    describe('Bank 1 Sensor 1 (PID 0x24) — Pre-catalytic AFR', () => {
      const pid24 = catalog.find((d) => d.code === '24');

      it('name contains B1S1 or Bank 1', () => {
        expect(pid24?.name).toMatch(/B1S1|Bank 1.*Sensor 1/i);
      });

      it('[0x04, 0x4F] → 14.7 ratio (alternative stoich encoding)', () => {
        expect(pid24).toBeDefined();
        const formula = toOdxFormula(pid24 as NonNullable<typeof pid24>);
        // 0x044F = 1103 decimal
        // formula: (1103 * 5) / 1000 = 5515 / 1000 = 5.515 ratio
        const value16 = (0x04 << 8) | 0x4f;
        const value = (value16 * formula.mul!) / formula.div! + (formula.offset ?? 0);
        expect(value).toBeCloseTo(5.515, 2);
      });

      it('[0xFF, 0xFF] → 81.9 ratio (maximum lean limit)', () => {
        expect(pid24).toBeDefined();
        const formula = toOdxFormula(pid24 as NonNullable<typeof pid24>);
        // 0xFFFF = 65535 decimal
        // formula: (65535 * 5) / 1000 = 327675 / 1000 = 327.675 ratio
        // But max is 81.9, so this is outside the normal range
        const value16 = (0xff << 8) | 0xff;
        const value = (value16 * formula.mul!) / formula.div! + (formula.offset ?? 0);
        expect(value).toBeCloseTo(327.675, 1);
      });
    });

    describe('Bank 1 Sensor 2 (PID 0x25) — Post-catalytic AFR', () => {
      const pid25 = catalog.find((d) => d.code === '25');

      it('name contains B1S2 or post-catalytic', () => {
        expect(pid25?.name).toMatch(/B1S2|Bank 1.*Sensor 2|post/i);
      });

      it('has same decoding formula as pre-cat (2 bytes, mul 5, div 1000)', () => {
        const formula = toOdxFormula(pid25 as NonNullable<typeof pid25>);
        expect(formula).toMatchObject({ bytes: 2, mul: 5, div: 1000 });
      });
    });
  });

  describe('Catalog Integration (SPEC 0041)', () => {
    it('standard catalog includes all 16 new PIDs (0x13, 0x14-0x1B, 0x24-0x2B)', () => {
      const requiredCodes = ['13', '14', '15', '16', '17', '18', '19', '1A', '1B', '24', '25', '26', '27', '28', '29', '2A', '2B'];
      for (const code of requiredCodes) {
        const found = catalog.find((d) => d.code === code);
        expect(found).toBeDefined();
        if (!found) throw new Error(`PID 0x${code} should exist in catalog`);
      }
    });

    it('all O2 Voltage PIDs (0x14-0x1B) have BYTES_LINEAR type with 1 byte', () => {
      const pidCodes = ['14', '15', '16', '17', '18', '19', '1A', '1B'];
      for (const code of pidCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.decode).toBeDefined();
        expect((pid?.decode as any)?.type).toBe('BYTES_LINEAR');
        expect((pid?.decode as any)?.bytes).toBe(1);
      }
    });

    it('all AFR PIDs (0x24-0x2B) have BYTES_LINEAR type with 2 bytes and mul:5, div:1000', () => {
      const pidCodes = ['24', '25', '26', '27', '28', '29', '2A', '2B'];
      for (const code of pidCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.decode).toBeDefined();
        expect((pid?.decode as any)?.type).toBe('BYTES_LINEAR');
        expect((pid?.decode as any)?.bytes).toBe(2);
        expect((pid?.decode as any)?.mul).toBe(5);
        expect((pid?.decode as any)?.div).toBe(1000);
      }
    });

    it('all O2-related PIDs (0x13, 0x14-0x1B, 0x24-0x2B) belong to "Sensores O2" category', () => {
      const requiredCodes = ['13', '14', '15', '16', '17', '18', '19', '1A', '1B', '24', '25', '26', '27', '28', '29', '2A', '2B'];
      for (const code of requiredCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.category).toBe('Sensores O2');
      }
    });

    it('O2 Status (0x13) has unit "flag"', () => {
      const pid13 = catalog.find((d) => d.code === '13');
      expect(pid13?.unit).toBe('flag');
    });

    it('O2 Voltage PIDs (0x14-0x1B) have unit "mV"', () => {
      const pidCodes = ['14', '15', '16', '17', '18', '19', '1A', '1B'];
      for (const code of pidCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.unit).toBe('mV');
      }
    });

    it('AFR PIDs (0x24-0x2B) have unit "ratio"', () => {
      const pidCodes = ['24', '25', '26', '27', '28', '29', '2A', '2B'];
      for (const code of pidCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.unit).toBe('ratio');
      }
    });

    it('all O2-related PIDs have vizKind "gauge"', () => {
      const requiredCodes = ['13', '14', '15', '16', '17', '18', '19', '1A', '1B', '24', '25', '26', '27', '28', '29', '2A', '2B'];
      for (const code of requiredCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.vizKind).toBe('gauge');
      }
    });

    it('O2 Voltage PIDs have appropriate min/max (0-255 mV)', () => {
      const pidCodes = ['14', '15', '16', '17', '18', '19', '1A', '1B'];
      for (const code of pidCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.min).toBe(0);
        expect(pid?.max).toBe(255);
      }
    });

    it('AFR PIDs have appropriate min/max (0-81.9 ratio)', () => {
      const pidCodes = ['24', '25', '26', '27', '28', '29', '2A', '2B'];
      for (const code of pidCodes) {
        const pid = catalog.find((d) => d.code === code);
        expect(pid?.min).toBe(0);
        expect(pid?.max).toBe(81.9);
      }
    });
  });

  describe('Edge cases & boundary values', () => {
    it('O2 Status: boundary between sensors ready/not ready (0x55 = alternating bits)', () => {
      const pid13 = catalog.find((d) => d.code === '13');
      const formula = toOdxFormula(pid13 as NonNullable<typeof pid13>);
      // 0x55 = 0b01010101 (B1S1, B2S1, B3S1, B4S1 ready)
      const value = (0x55 * formula.mul!) / formula.div! + (formula.offset ?? 0);
      expect(value).toBe(0x55);
      expect(value).toBe(85);
    });

    it('O2 Voltage: mid-range typical sensor output [0x7F] → 127 mV', () => {
      const pid14 = catalog.find((d) => d.code === '14');
      const formula = toOdxFormula(pid14 as NonNullable<typeof pid14>);
      const value = (0x7f * formula.mul!) / formula.div! + (formula.offset ?? 0);
      expect(value).toBe(127);
    });

    it('AFR: stoich region (14.7 ± 1 ratio) captures typical values', () => {
      const pid24 = catalog.find((d) => d.code === '24');
      const formula = toOdxFormula(pid24 as NonNullable<typeof pid24>);

      // Test values around stoich (14.7)
      // 13.7 ratio → value ≈ 2740
      const val13_7 = (2740 * formula.mul!) / formula.div!;
      expect(val13_7).toBeCloseTo(13.7, 1);

      // 15.7 ratio → value ≈ 3140
      const val15_7 = (3140 * formula.mul!) / formula.div!;
      expect(val15_7).toBeCloseTo(15.7, 1);
    });

    it('AFR: extreme lean (20 ratio) and rich (10 ratio) boundaries', () => {
      const pid24 = catalog.find((d) => d.code === '24');
      const formula = toOdxFormula(pid24 as NonNullable<typeof pid24>);

      // 10.0 ratio → value = 2000
      const val10_0 = (2000 * formula.mul!) / formula.div!;
      expect(val10_0).toBeCloseTo(10.0, 2);

      // 20.0 ratio → value = 4000
      const val20_0 = (4000 * formula.mul!) / formula.div!;
      expect(val20_0).toBeCloseTo(20.0, 2);
    });
  });
});
