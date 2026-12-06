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
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { CodeDiscoveryService } from './code_discovery_service';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { DEFAULT_DISCOVERY_OPTIONS } from '@/config/discovery_options';
import { DIAGNOSTIC_ECU_ADDRESSES } from '@/core/constants/ecu_names';
import { logInfo } from '@/lib/logger';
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
  return { scanRange, scanner: { scanRange, scanIds: jest.fn().mockResolvedValue([]) } };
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

describe('CodeDiscoveryService.discoverAll (SPEC 0057, multi-ECU)', () => {
  const tcmDid = (ecu: string): DiscoveredCode =>
    DiscoveredCode.create({ kind: 'DID', id: '0030', ecuAddress: ecu, status: 'SUPPORTED', payloadLength: 1, sampleBytes: [3] });

  it('engine as today, absent ECUs cost one probe and no report, present ones get their own DID-only report', async () => {
    const pidScanner = buildPidScanner([0x0c]);
    const { scanner: engineScanner } = buildDidScanner([didSupported0093]);
    const { save, repo } = buildRepository(null);
    const isPresent = jest.fn(async (ecu: string) => ecu === '7E1');
    const tcmScanRange = jest.fn(async (_s: number, _e: number, o: DidScanOptions) => {
      o.onProgress?.({ scanned: 1, total: 1, found: 1 });
      return [tcmDid(o.ecuAddress ?? '?')];
    });
    const scannerFor = jest.fn((ecu: string): IUdsDidScanner => (ecu === '7E0' ? engineScanner : { scanRange: tcmScanRange, scanIds: jest.fn() }));
    const progress: unknown[] = [];
    const service = new CodeDiscoveryService(pidScanner, engineScanner, repo);

    const reports = await service.discoverAll({
      vehicleId: 'v1',
      presence: { isPresent },
      scannerFor,
      options: { ecuAddresses: ['7E0', '7E1', '7E2'] },
      onProgress: (p) => progress.push(p)
    });

    expect(reports.map((r) => r.ecuAddress)).toEqual(['7E0', '7E1']);
    expect(isPresent.mock.calls.map((c) => c[0])).toEqual(['7E1', '7E2']);
    expect(pidScanner.scanSupportedPids).toHaveBeenCalledTimes(1);
    expect(reports[1].codes.map((c) => `${c.kind}:${c.id}@${c.ecuAddress}`)).toEqual(['DID:0030@7E1']);
    expect(save).toHaveBeenCalledTimes(2);
    expect(progress).toContainEqual({ scanned: 1, total: 1, found: 1, ecuAddress: '7E1' });
  });

  it('stops before probing more ECUs when aborted', async () => {
    const controller = new AbortController();
    const { scanner } = buildDidScanner([]);
    const { repo } = buildRepository(null);
    const isPresent = jest.fn(async () => true);
    const service = new CodeDiscoveryService(buildPidScanner([]), scanner, repo);
    controller.abort();
    const reports = await service.discoverAll({
      vehicleId: 'v1',
      presence: { isPresent },
      scannerFor: () => scanner,
      options: { ecuAddresses: ['7E0', '7E1'], signal: controller.signal }
    });
    expect(reports.map((r) => r.ecuAddress)).toEqual(['7E0']);
    expect(isPresent).not.toHaveBeenCalled();
  });
});

describe('CodeDiscoveryService catalog DIDs (SPEC 0059 RF5)', () => {
  const engineDid = (id: string, status: 'SUPPORTED' | 'NOT_SUPPORTED'): DiscoveredCode =>
    DiscoveredCode.create({ kind: 'DID', id, ecuAddress: '7E0', status, ...(status === 'SUPPORTED' ? { payloadLength: 2, sampleBytes: [0x0e, 0x00] } : {}) });

  it('probes the catalog DIDs outside didRange on the engine, once each, and merges them into the same report', async () => {
    const scanRange = jest.fn(async (_s: number, _e: number, o: DidScanOptions) => {
      o.onProgress?.({ scanned: 256, total: 256, found: 1 });
      return [didSupported0093];
    });
    const scanIds = jest.fn(async (ids: readonly number[], o: DidScanOptions) => {
      o.onProgress?.({ scanned: ids.length, total: ids.length, found: 1 });
      return [engineDid('11BD', 'SUPPORTED'), engineDid('24FC', 'NOT_SUPPORTED')];
    });
    const { save, repo } = buildRepository(null);
    const progress: unknown[] = [];
    // 0x0093 lies inside the default range: it must not be probed a second time.
    const service = new CodeDiscoveryService(buildPidScanner([]), { scanRange, scanIds }, repo, [0x24fc, 0x0093, 0x11bd, 0x24fc]);

    const report = await service.discover({ vehicleId: 'v1', onProgress: (p) => progress.push(p) });

    expect(scanIds).toHaveBeenCalledTimes(1);
    expect(scanIds.mock.calls[0][0]).toEqual([0x11bd, 0x24fc]);
    expect((scanIds.mock.calls[0][1] as DidScanOptions).ecuAddress).toBe('7E0');
    expect(report.codes.map((c) => `${c.id}:${c.status}`).sort()).toEqual(['0093:SUPPORTED', '11BD:SUPPORTED', '24FC:NOT_SUPPORTED']);
    expect(save).toHaveBeenCalledTimes(1);
    // One sweep for the progress bar: 256 range DIDs + 2 catalog DIDs.
    expect(progress).toEqual([
      { scanned: 256, total: 258, found: 1 },
      { scanned: 258, total: 258, found: 2 }
    ]);
  });

  it('other ECUs never get the catalog DIDs', async () => {
    const { scanner } = buildDidScanner([]);
    const { repo } = buildRepository(null);
    const service = new CodeDiscoveryService(buildPidScanner([]), scanner, repo, [0x11bd]);

    await service.discover({ vehicleId: 'v1', ecuAddress: '7E1', options: { includePidScan: false } });

    expect(scanner.scanIds).not.toHaveBeenCalled();
  });

  it('discoverAll: only the engine report contains catalog DIDs', async () => {
    const engineIds = jest.fn().mockResolvedValue([engineDid('11BD', 'SUPPORTED')]);
    const engineScanner: IUdsDidScanner = { scanRange: jest.fn().mockResolvedValue([]), scanIds: engineIds };
    const tcmIds = jest.fn().mockResolvedValue([]);
    const tcmScanner: IUdsDidScanner = { scanRange: jest.fn().mockResolvedValue([]), scanIds: tcmIds };
    const { repo } = buildRepository(null);
    const service = new CodeDiscoveryService(buildPidScanner([]), engineScanner, repo, [0x11bd]);

    const reports = await service.discoverAll({
      vehicleId: 'v1',
      presence: { isPresent: async () => true },
      scannerFor: (ecu) => (ecu === '7E0' ? engineScanner : tcmScanner),
      options: { ecuAddresses: ['7E0', '7E1'] }
    });

    expect(reports[0].codes.map((c) => c.id)).toEqual(['11BD']);
    expect(reports[1].codes).toEqual([]);
    expect(tcmIds).not.toHaveBeenCalled();
  });

  it('skips the catalog probe after an abort during the range sweep', async () => {
    const controller = new AbortController();
    const scanRange = jest.fn(async () => {
      controller.abort();
      return [];
    });
    const scanIds = jest.fn().mockResolvedValue([]);
    const { repo } = buildRepository(null);
    const service = new CodeDiscoveryService(buildPidScanner([]), { scanRange, scanIds }, repo, [0x11bd]);

    await service.discover({ vehicleId: 'v1', options: { signal: controller.signal } });

    expect(scanIds).not.toHaveBeenCalled();
  });
});

describe('CodeDiscoveryService.discoverAll — gateway-routed units (SPEC 0061 RF4)', () => {
  it('default addresses include the VAG units after 7E0..7E7', () => {
    expect(DEFAULT_DISCOVERY_OPTIONS.ecuAddresses).toEqual(DIAGNOSTIC_ECU_ADDRESSES);
    expect(DEFAULT_DISCOVERY_OPTIONS.ecuAddresses).toContain('714');
  });

  it('a present unit gets a persisted report without any DID sweep; previous codes are kept', async () => {
    const { scanner: engineScanner } = buildDidScanner([]);
    const unitScanner: IUdsDidScanner = { scanRange: jest.fn(), scanIds: jest.fn() };
    const kept = DiscoveredCode.create({ kind: 'DID', id: '22D1', ecuAddress: '714', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [1] });
    const load = jest.fn(async (_v: string, ecu: string) => (ecu === '714' ? DiscoveryReport.create('v1', '714', [kept]) : null));
    const save = jest.fn().mockResolvedValue(undefined);
    const service = new CodeDiscoveryService(buildPidScanner([]), engineScanner, { save, load });

    const reports = await service.discoverAll({
      vehicleId: 'v1',
      presence: { isPresent: async (ecu) => ecu === '710' || ecu === '714' },
      scannerFor: () => unitScanner,
      options: { ecuAddresses: ['7E0', '710', '714', '746'] }
    });

    expect(reports.map((r) => r.ecuAddress)).toEqual(['7E0', '710', '714']);
    expect(unitScanner.scanRange).not.toHaveBeenCalled();
    expect(unitScanner.scanIds).not.toHaveBeenCalled();
    expect(reports[2].codes.map((c) => c.id)).toEqual(['22D1']);
    expect(save.mock.calls.map((c) => (c[0] as DiscoveryReport).ecuAddress)).toEqual(['7E0', '710', '714']);
  });

  it('AdapterUnsupportedError on a unit is logged and skipped; the sweep goes on', async () => {
    const { scanner } = buildDidScanner([]);
    const { repo } = buildRepository(null);
    const isPresent = jest.fn(async (ecu: string) => {
      if (ecu === '714' || ecu === '710') throw new AdapterUnsupportedError('no receive filter');
      return ecu === '7E1';
    });
    const service = new CodeDiscoveryService(buildPidScanner([]), scanner, repo);
    const reports = await service.discoverAll({
      vehicleId: 'v1',
      presence: { isPresent },
      scannerFor: () => scanner,
      options: { ecuAddresses: ['7E0', '710', '714', '7E1'] }
    });
    expect(reports.map((r) => r.ecuAddress)).toEqual(['7E0', '7E1']);
    expect(logInfo).toHaveBeenCalledWith('discovery', expect.stringMatching(/adapter/), expect.objectContaining({ ecu: '710' }));
  });

  it('other presence errors still propagate', async () => {
    const { scanner } = buildDidScanner([]);
    const { repo } = buildRepository(null);
    const service = new CodeDiscoveryService(buildPidScanner([]), scanner, repo);
    await expect(
      service.discoverAll({
        vehicleId: 'v1',
        presence: { isPresent: async () => Promise.reject(new Error('link')) },
        scannerFor: () => scanner,
        options: { ecuAddresses: ['7E0', '714'] }
      })
    ).rejects.toThrow('link');
  });
});
