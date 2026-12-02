import fs from 'fs';
import os from 'os';
import path from 'path';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { FileCodeCatalogRepository } from '@/infrastructure/file_code_catalog_repository';
import { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import { IUdsDidScanner } from '@/core/interfaces/uds_did_scanner';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';

/**
 * Integration test for SPEC 0017's deterministic core: PID scan + DID scan +
 * merge + persist, orchestrated end-to-end by CodeDiscoveryService. Scanners
 * are mocked directly (their own unit tests already cover the wire-level
 * behavior); the repository is a real FileCodeCatalogRepository pointed at a
 * temp dir, so persistence is exercised for real.
 */
function buildMockPidScanner(pids: number[] = []): IObdPidScanner {
  return { scanSupportedPids: jest.fn().mockResolvedValue(pids) };
}

function buildMockDidScanner(codes: DiscoveredCode[] = []): { scanRange: jest.Mock; scanner: IUdsDidScanner } {
  const scanRange = jest.fn().mockResolvedValue(codes);
  return { scanRange, scanner: { scanRange } };
}

describe('CodeDiscoveryService.discover() (design doc S7)', () => {
  let tempDir: string;
  let repository: FileCodeCatalogRepository;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coche-discovery-svc-'));
    repository = new FileCodeCatalogRepository(tempDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('runs PID scan + DID scan, merges results, persists, and returns a DiscoveryReport', async () => {
    const pidScanner = buildMockPidScanner([0x0c, 0x0d]);
    const didCode = DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    });
    const { scanRange, scanner: didScanner } = buildMockDidScanner([didCode]);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repository);

    const report = await service.discover({ vehicleId: 'ibiza-6f' });

    expect(pidScanner.scanSupportedPids).toHaveBeenCalledTimes(1);
    expect(scanRange).toHaveBeenCalledTimes(1);
    expect(report.vehicleId).toBe('ibiza-6f');
    expect(report.ecuAddress).toBe('7E0');

    const pidCodeIds = report.codes.filter((c) => c.kind === 'PID').map((c) => c.id);
    expect(pidCodeIds).toEqual(expect.arrayContaining(['0C', '0D']));
    const didCodeResult = report.codes.find((c) => c.kind === 'DID' && c.id === '0093');
    expect(didCodeResult?.status).toBe('SUPPORTED');

    const persisted = await repository.load('ibiza-6f', '7E0');
    expect(persisted).not.toBeNull();
    expect(persisted!.codes.length).toBe(report.codes.length);
  });

  it('PID codes are modeled with payloadLength:0 and empty sampleBytes (support scan only)', async () => {
    const pidScanner = buildMockPidScanner([0x0c]);
    const { scanner: didScanner } = buildMockDidScanner([]);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repository);

    const report = await service.discover({ vehicleId: 'ibiza-6f' });

    const pidCode = report.codes.find((c) => c.kind === 'PID' && c.id === '0C');
    expect(pidCode?.payloadLength).toBe(0);
    expect(pidCode?.sampleBytes).toEqual([]);
    expect(pidCode?.status).toBe('SUPPORTED');
  });

  it('skips the PID scan when includePidScan is false', async () => {
    const pidScanner = buildMockPidScanner([0x0c]);
    const { scanner: didScanner } = buildMockDidScanner([]);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repository);

    const report = await service.discover({ vehicleId: 'ibiza-6f', options: { includePidScan: false } });

    expect(pidScanner.scanSupportedPids).not.toHaveBeenCalled();
    expect(report.codes.filter((c) => c.kind === 'PID')).toHaveLength(0);
  });

  it('defaults ecuAddress to "7E0" when not provided', async () => {
    const pidScanner = buildMockPidScanner([]);
    const { scanner: didScanner } = buildMockDidScanner([]);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repository);

    const report = await service.discover({ vehicleId: 'ibiza-6f' });

    expect(report.ecuAddress).toBe('7E0');
  });

  it('passes options (didRange, delayMs, signal) through to the DID scanner', async () => {
    const pidScanner = buildMockPidScanner([]);
    const { scanRange, scanner: didScanner } = buildMockDidScanner([]);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repository);
    const controller = new AbortController();

    await service.discover({
      vehicleId: 'ibiza-6f',
      options: { didRange: { start: 0x0090, end: 0x0092 }, delayMs: 0, signal: controller.signal }
    });

    expect(scanRange).toHaveBeenCalledWith(
      0x0090,
      0x0092,
      expect.objectContaining({ delayMs: 0, ecuAddress: '7E0', signal: controller.signal })
    );
  });

  describe('CA6: merge non-degradation across two discover() calls', () => {
    it('a stored SUPPORTED is not downgraded by a later INCONCLUSIVE for the same DID', async () => {
      const supportedCode = DiscoveredCode.create({
        kind: 'DID',
        id: '0093',
        ecuAddress: '7E0',
        status: 'SUPPORTED',
        payloadLength: 1,
        sampleBytes: [0x18]
      });
      const inconclusiveCode = DiscoveredCode.create({
        kind: 'DID',
        id: '0093',
        ecuAddress: '7E0',
        status: 'INCONCLUSIVE'
      });

      const pidScanner = buildMockPidScanner([]);

      // Scan 1: 0093 SUPPORTED
      const { scanner: didScanner1 } = buildMockDidScanner([supportedCode]);
      const service1 = new CodeDiscoveryService(pidScanner, didScanner1, repository);
      await service1.discover({ vehicleId: 'ibiza-6f', options: { delayMs: 0 } });

      // Scan 2: 0093 INCONCLUSIVE (e.g. a transient timeout on re-scan)
      const { scanner: didScanner2 } = buildMockDidScanner([inconclusiveCode]);
      const service2 = new CodeDiscoveryService(pidScanner, didScanner2, repository);
      const report2 = await service2.discover({ vehicleId: 'ibiza-6f', options: { delayMs: 0 } });

      const finalCode = report2.codes.find((c) => c.identityKey() === 'DID:7E0:0093');
      expect(finalCode?.status).toBe('SUPPORTED');

      const persisted = await repository.load('ibiza-6f', '7E0');
      const persistedCode = persisted!.codes.find((c) => c.identityKey() === 'DID:7E0:0093');
      expect(persistedCode?.status).toBe('SUPPORTED');
    });

    it('a fresh SUPPORTED upgrades a previously stored INCONCLUSIVE', async () => {
      const inconclusiveCode = DiscoveredCode.create({
        kind: 'DID',
        id: '0094',
        ecuAddress: '7E0',
        status: 'INCONCLUSIVE'
      });
      const supportedCode = DiscoveredCode.create({
        kind: 'DID',
        id: '0094',
        ecuAddress: '7E0',
        status: 'SUPPORTED',
        payloadLength: 1,
        sampleBytes: [0x01]
      });

      const pidScanner = buildMockPidScanner([]);

      const { scanner: didScanner1 } = buildMockDidScanner([inconclusiveCode]);
      const service1 = new CodeDiscoveryService(pidScanner, didScanner1, repository);
      await service1.discover({ vehicleId: 'ibiza-6f', options: { delayMs: 0 } });

      const { scanner: didScanner2 } = buildMockDidScanner([supportedCode]);
      const service2 = new CodeDiscoveryService(pidScanner, didScanner2, repository);
      const report2 = await service2.discover({ vehicleId: 'ibiza-6f', options: { delayMs: 0 } });

      const finalCode = report2.codes.find((c) => c.identityKey() === 'DID:7E0:0094');
      expect(finalCode?.status).toBe('SUPPORTED');
    });

    it('first discover() with no previous catalog (load returns null) succeeds and persists', async () => {
      const pidScanner = buildMockPidScanner([]);
      const { scanner: didScanner } = buildMockDidScanner([
        DiscoveredCode.create({ kind: 'DID', id: '0091', ecuAddress: '7E0', status: 'NOT_SUPPORTED' })
      ]);
      const service = new CodeDiscoveryService(pidScanner, didScanner, repository);

      const preExisting = await repository.load('ibiza-6f', '7E0');
      expect(preExisting).toBeNull();

      const report = await service.discover({ vehicleId: 'ibiza-6f', options: { delayMs: 0 } });

      expect(report.codes).toHaveLength(1);
      expect(report.stats.scanned).toBe(1);
    });
  });
});
