import fs from 'fs';
import os from 'os';
import path from 'path';
import { FileCodeCatalogRepository } from '@/infrastructure/file_code_catalog_repository';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';

function buildReport(): DiscoveryReport {
  const codes = [
    DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    }),
    DiscoveredCode.create({ kind: 'DID', id: '0091', ecuAddress: '7E0', status: 'NOT_SUPPORTED' }),
    DiscoveredCode.create({ kind: 'DID', id: '0092', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 })
  ];
  return DiscoveryReport.create('ibiza-6f', '7E0', codes);
}

describe('FileCodeCatalogRepository (design doc S8)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coche-catalog-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('CA9: round-trip save/load', () => {
    it('save() then load() for the same (vehicleId, ecuAddress) returns an equals-equivalent report', async () => {
      const repo = new FileCodeCatalogRepository(tempDir);
      const original = buildReport();

      await repo.save(original);
      const loaded = await repo.load('ibiza-6f', '7E0');

      expect(loaded).not.toBeNull();
      expect(loaded!.vehicleId).toBe(original.vehicleId);
      expect(loaded!.ecuAddress).toBe(original.ecuAddress);
      expect(loaded!.stats).toEqual(original.stats);
      loaded!.codes.forEach((code, i) => {
        expect(code.equals(original.codes[i])).toBe(true);
      });
    });

    it('writes a JSON file at <baseDir>/<vehicleId>__<ecuAddress>.json', async () => {
      const repo = new FileCodeCatalogRepository(tempDir);
      await repo.save(buildReport());

      const filePath = path.join(tempDir, 'ibiza-6f__7E0.json');
      expect(fs.existsSync(filePath)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(parsed.vehicleId).toBe('ibiza-6f');
      expect(parsed.ecuAddress).toBe('7E0');
    });

    it('creates the baseDir if it does not exist yet', async () => {
      const nestedDir = path.join(tempDir, 'nested', 'catalog');
      const repo = new FileCodeCatalogRepository(nestedDir);

      await repo.save(buildReport());

      expect(fs.existsSync(nestedDir)).toBe(true);
    });

    it('sanitizes vehicleId/ecuAddress segments to avoid path traversal in the filename', async () => {
      const repo = new FileCodeCatalogRepository(tempDir);
      const codes = [DiscoveredCode.create({ kind: 'DID', id: '0091', ecuAddress: '../evil', status: 'NOT_SUPPORTED' })];
      const report = DiscoveryReport.create('../../evil', '../evil', codes);

      await repo.save(report);

      const entries = fs.readdirSync(tempDir);
      expect(entries.some((f) => f.includes('..'))).toBe(false);
    });
  });

  describe('load() of a nonexistent catalog', () => {
    it('returns null (not an error) for an (vehicleId, ecuAddress) never saved', async () => {
      const repo = new FileCodeCatalogRepository(tempDir);

      const result = await repo.load('nonexistent-vehicle', '7E0');

      expect(result).toBeNull();
    });
  });

  describe('multiple (vehicleId, ecuAddress) pairs do not collide', () => {
    it('saves and loads two different ecuAddress catalogs for the same vehicle independently', async () => {
      const repo = new FileCodeCatalogRepository(tempDir);
      const reportEcu0 = buildReport();
      const reportEcu1 = DiscoveryReport.create('ibiza-6f', '7E1', [
        DiscoveredCode.create({ kind: 'DID', id: '00AA', ecuAddress: '7E1', status: 'NOT_SUPPORTED' })
      ]);

      await repo.save(reportEcu0);
      await repo.save(reportEcu1);

      const loaded0 = await repo.load('ibiza-6f', '7E0');
      const loaded1 = await repo.load('ibiza-6f', '7E1');

      expect(loaded0!.codes.length).toBe(3);
      expect(loaded1!.codes.length).toBe(1);
      expect(loaded1!.codes[0].id).toBe('00AA');
    });
  });

  describe('default baseDir', () => {
    it('constructs without an explicit baseDir (uses DEFAULT_CATALOG_DIR)', () => {
      expect(() => new FileCodeCatalogRepository()).not.toThrow();
    });
  });
});
