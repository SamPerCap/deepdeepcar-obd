/**
 * SPEC 0028 (contract §4.1) — CodeDiscoveryService ported to mobile
 * (de-decorated: plain 3-arg constructor, no Inversify, no `@/config` import).
 * Behaviour is byte-identical to
 * packages/backend/src/application/services/code_discovery_service.ts
 * (already covered there via tests/integration/code_discovery_service.test.ts);
 * this suite only re-verifies the port with mocked
 * IObdPidScanner/IUdsDidScanner/ICodeCatalogRepository (plain objects, no DI
 * container) against the fusion / no-degradation / onProgress-passthrough /
 * includePidScan contracts called out in the SPEC 0028 architecture contract
 * (§4.1, CA1).
 */
import { CodeDiscoveryService } from './code_discovery_service';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import type { IUdsDidScanner, DidScanOptions } from '@/core/interfaces/uds_did_scanner';
import type { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';

function buildPidScanner(pids: number[] = []): IObdPidScanner {
  return { scanSupportedPids: jest.fn().mockResolvedValue(pids) };
}

function buildDidScanner(codes: DiscoveredCode[] = []): { scanRange: jest.Mock; scanner: IUdsDidScanner } {
  const scanRange = jest.fn().mockResolvedValue(codes);
  return { scanRange, scanner: { scanRange } };
}

function buildRepository(previous: DiscoveryReport | null = null): {
  save: jest.Mock;
  load: jest.Mock;
  repo: ICodeCatalogRepository;
} {
  const save = jest.fn().mockResolvedValue(undefined);
  const load = jest.fn().mockResolvedValue(previous);
  return { save, load, repo: { save, load } };
}

const didSupported0093 = DiscoveredCode.create({
  kind: 'DID',
  id: '0093',
  ecuAddress: '7E0',
  status: 'SUPPORTED',
  payloadLength: 1,
  sampleBytes: [0x18]
});

describe('CodeDiscoveryService (SPEC 0028 port, CA1)', () => {
  it('discovers PID + DID codes, merges against no previous catalog (load → null), and persists once', async () => {
    const pidScanner = buildPidScanner([0x0c]);
    const { scanner: didScanner } = buildDidScanner([didSupported0093]);
    const { save, load, repo } = buildRepository(null);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repo);

    const report = await service.discover({ vehicleId: 'v1' });

    expect(load).toHaveBeenCalledWith('v1', '7E0');
    const pidCode = report.codes.find((c) => c.kind === 'PID' && c.id === '0C');
    expect(pidCode?.status).toBe('SUPPORTED');
    const didCode = report.codes.find((c) => c.kind === 'DID' && c.id === '0093');
    expect(didCode?.status).toBe('SUPPORTED');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(report);
  });

  it('does not downgrade a previously SUPPORTED code when the fresh scan returns INCONCLUSIVE for the same identity', async () => {
    const previousSupported = DiscoveryReport.create('v1', '7E0', [didSupported0093]);
    const freshInconclusive = DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'INCONCLUSIVE'
    });
    const pidScanner = buildPidScanner([]);
    const { scanner: didScanner } = buildDidScanner([freshInconclusive]);
    const { repo } = buildRepository(previousSupported);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repo);

    const report = await service.discover({ vehicleId: 'v1' });

    const merged = report.codes.find((c) => c.identityKey() === 'DID:7E0:0093');
    expect(merged?.status).toBe('SUPPORTED');
  });

  it('forwards the onProgress callback unchanged into the DID scanner options (buildDidOpts passthrough)', async () => {
    const pidScanner = buildPidScanner([]);
    const { scanRange, scanner: didScanner } = buildDidScanner([]);
    const { repo } = buildRepository(null);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repo);
    const onProgress = jest.fn();

    await service.discover({ vehicleId: 'v1', onProgress });

    expect(scanRange).toHaveBeenCalledTimes(1);
    const opts = scanRange.mock.calls[0][2] as DidScanOptions;
    expect(opts.onProgress).toBe(onProgress);
  });

  it('skips the PID scan entirely when options.includePidScan is false', async () => {
    const pidScanner = buildPidScanner([0x0c]);
    const { scanner: didScanner } = buildDidScanner([]);
    const { repo } = buildRepository(null);
    const service = new CodeDiscoveryService(pidScanner, didScanner, repo);

    const report = await service.discover({ vehicleId: 'v1', options: { includePidScan: false } });

    expect(pidScanner.scanSupportedPids).not.toHaveBeenCalled();
    expect(report.codes.filter((c) => c.kind === 'PID')).toHaveLength(0);
  });
});
