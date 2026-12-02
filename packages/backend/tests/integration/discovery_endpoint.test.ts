import express, { Express } from 'express';
import request from 'supertest';
import { createDiscoveryRouter } from '@/api/routes/discovery';
import { errorHandlerMiddleware } from '@/api/middleware/error_handler';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import { IUdsDidScanner } from '@/core/interfaces/uds_did_scanner';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';

/**
 * Integration test for SPEC 0021's discovery endpoint (contract:
 * specs/active/0021_contract.md §1/§3). The router is exercised with a real
 * CodeDiscoveryService wired to mock scanners (no hardware) and a stub
 * repository (persistence is already covered by SPEC 0017's
 * code_discovery_service.test.ts); the router's in-memory run state
 * (start/status/anti-contamination) is what's under test here.
 */

function buildStubRepository(): ICodeCatalogRepository {
  return {
    load: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockResolvedValue(undefined)
  };
}

function buildMockPidScanner(pids: number[] = []): IObdPidScanner {
  return { scanSupportedPids: jest.fn().mockResolvedValue(pids) };
}

function buildService(
  scanRange: jest.Mock,
  pidScanner: IObdPidScanner = buildMockPidScanner([])
): CodeDiscoveryService {
  const didScanner: IUdsDidScanner = { scanRange };
  return new CodeDiscoveryService(pidScanner, didScanner, buildStubRepository());
}

function buildApp(service: CodeDiscoveryService): Express {
  const app = express();
  app.use(express.json());
  app.use(createDiscoveryRouter(service));
  app.use(errorHandlerMiddleware);
  return app;
}

/** Poll GET /api/discovery/status until running:false (bounded, no fixed sleep). */
async function waitDone(app: Express, tries = 50): Promise<request.Response['body']> {
  for (let i = 0; i < tries; i++) {
    const r = await request(app).get('/api/discovery/status');
    if (!r.body.running) return r.body;
    await new Promise((res) => setTimeout(res, 5));
  }
  throw new Error('discovery did not finish');
}

describe('POST /api/discovery/start + GET /api/discovery/status (SPEC 0021)', () => {
  it('CA1: 202 with runId, then status reflects running:false and a report with codes', async () => {
    const didCode = DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    });
    const scanRange = jest.fn().mockResolvedValue([didCode]);
    const app = buildApp(buildService(scanRange));

    const startResponse = await request(app).post('/api/discovery/start');

    expect(startResponse.status).toBe(202);
    expect(typeof startResponse.body.runId).toBe('string');
    expect(startResponse.body.runId.length).toBeGreaterThan(0);

    const status = await waitDone(app);

    expect(status.running).toBe(false);
    expect(status.error).toBeNull();
    expect(status.report).not.toBeNull();
    expect(status.report.vehicleId).toBe('ibiza-6f');
    const foundCode = status.report.codes.find(
      (c: { kind: string; id: string }) => c.kind === 'DID' && c.id === '0093'
    );
    expect(foundCode?.status).toBe('SUPPORTED');
    expect(status.found).toBeGreaterThanOrEqual(1);
  });

  it('GET /api/discovery/status is 200 with the idle snapshot before any start', async () => {
    const scanRange = jest.fn().mockResolvedValue([]);
    const app = buildApp(buildService(scanRange));

    const response = await request(app).get('/api/discovery/status');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      running: false,
      scanned: 0,
      total: 0,
      found: 0,
      report: null,
      error: null
    });
  });

  it('CA2: a second start while one is running returns 409 without interrupting the active scan', async () => {
    const didCode = DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    });
    let release!: () => void;
    const gate = new Promise<DiscoveredCode[]>((resolve) => {
      release = () => resolve([didCode]);
    });
    const scanRange = jest.fn().mockReturnValue(gate);
    const app = buildApp(buildService(scanRange));

    const firstStart = await request(app).post('/api/discovery/start');
    expect(firstStart.status).toBe(202);

    const secondStart = await request(app).post('/api/discovery/start');
    expect(secondStart.status).toBe(409);
    expect(secondStart.body).toEqual({ error: 'discovery already running' });

    // The active scan was not interrupted by the 409: releasing the gate lets
    // it complete normally, and scanRange was only ever invoked once (the
    // 409 must not have started a second discover()).
    release();
    const status = await waitDone(app);

    expect(status.running).toBe(false);
    expect(status.report).not.toBeNull();
    expect(scanRange).toHaveBeenCalledTimes(1);
  });

  it('CA3: a rejected discover() surfaces running:false and an error message, never stuck at running:true', async () => {
    const scanRange = jest.fn().mockRejectedValue(new Error('conector caído'));
    const app = buildApp(buildService(scanRange));

    const startResponse = await request(app).post('/api/discovery/start');
    expect(startResponse.status).toBe(202);

    const status = await waitDone(app);

    expect(status.running).toBe(false);
    expect(status.error).toBe('conector caído');
    expect(status.report).toBeNull();

    // Not stuck: a subsequent start is accepted again (202, not 409).
    const restart = await request(app).post('/api/discovery/start');
    expect(restart.status).toBe(202);
  });

  it('anti-contamination (contract §0.5/§1.3): a callback from a completed/failed run never overwrites a newer published run', async () => {
    // Run 1 fails via a deferred rejection so its .catch fires AFTER run 2 has
    // already been started and published. If the router mutated a shared
    // module-level `state` variable instead of the captured `run` object, run
    // 1's late .catch would stomp run 2's in-flight state.
    let rejectRun1!: (err: Error) => void;
    const run1Gate = new Promise<DiscoveredCode[]>((_resolve, reject) => {
      rejectRun1 = reject;
    });
    const run2Code = DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    });
    const scanRange = jest
      .fn()
      .mockReturnValueOnce(run1Gate)
      .mockResolvedValueOnce([run2Code]);
    const app = buildApp(buildService(scanRange));

    const firstStart = await request(app).post('/api/discovery/start');
    expect(firstStart.status).toBe(202);

    // Run 1 fails, which flips running back to false and publishes room for a
    // new start.
    rejectRun1(new Error('run1 failed'));
    const afterRun1 = await waitDone(app);
    expect(afterRun1.error).toBe('run1 failed');

    // Run 2 starts and completes normally; its snapshot must be the final
    // published state, unpolluted by run 1's already-settled callback.
    const secondStart = await request(app).post('/api/discovery/start');
    expect(secondStart.status).toBe(202);
    const afterRun2 = await waitDone(app);

    expect(afterRun2.error).toBeNull();
    expect(afterRun2.report).not.toBeNull();
    const foundCode = afterRun2.report.codes.find(
      (c: { kind: string; id: string }) => c.kind === 'DID' && c.id === '0093'
    );
    expect(foundCode?.status).toBe('SUPPORTED');
  });
});
