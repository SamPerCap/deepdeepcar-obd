import { Router, Request, Response } from 'express';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { DiscoveryReportProps } from '@/core/value_objects/discovery_report';
// Undecorated module: safe to import the container itself (like sensors.ts/
// devices.ts); @injectable classes import TYPES from di_types to avoid the cycle.
import { container, TYPES } from '@/di_container';

/** Default vehicle of this app (Seat Ibiza 6F, reference vehicle). RF1. */
const DEFAULT_VEHICLE_ID = 'ibiza-6f';

/**
 * Snapshot exposed by GET /api/discovery/status (RF2/RF3). `report` is the
 * serialized form (report.toJSON()) or null while running / before finishing;
 * `error` is the rejection message if discover() failed, else null.
 */
interface DiscoverySnapshot {
  running: boolean;
  scanned: number;
  total: number;
  found: number;
  report: DiscoveryReportProps | null;
  error: string | null;
}

/** Fresh idle snapshot; also used as the per-run object seed (§1.2). */
const idle = (): DiscoverySnapshot => ({
  running: false,
  scanned: 0,
  total: 0,
  found: 0,
  report: null,
  error: null
});

/**
 * Builds the /api/discovery router. Accepts an injected CodeDiscoveryService
 * (default resolved from the DI container at call time, so tests inject their
 * own service with mock scanners and never touch hardware). Thin HTTP adapter
 * (SRP/DIP): reuses CodeDiscoveryService.discover() unchanged (SPEC 0017) and
 * keeps the in-memory scan state in this module's closure, not in the service.
 */
export function createDiscoveryRouter(
  discoveryService: CodeDiscoveryService = container.get<CodeDiscoveryService>(
    TYPES.CodeDiscoveryService
  )
): Router {
  const router = Router();

  // "Published" state = exactly what GET /status returns. Each start replaces
  // it with a fresh per-run object (§1.2/§0.5) so an old run's callbacks can
  // never cross-write a newer run's state.
  let state: DiscoverySnapshot = idle();
  let runSeq = 0;

  router.post('/api/discovery/start', (_req: Request, res: Response) => {
    if (state.running) {
      return res.status(409).json({ error: 'discovery already running' });
    }
    const run: DiscoverySnapshot = idle();
    run.running = true;
    state = run; // publish the new run before kicking off the async work
    const runId = `run-${Date.now()}-${++runSeq}`;
    startDiscovery(discoveryService, run);
    return res.status(202).json({ runId });
  });

  router.get('/api/discovery/status', (_req: Request, res: Response) => {
    res.status(200).json(state);
  });

  return router;
}

/**
 * Fires discover() in the background and mutates the CAPTURED `run` object
 * (never the module's `state`) from its callbacks (§0.5 anti-contamination).
 * discover() runs outside the request/response cycle, so its rejection is
 * caught here and reflected in the snapshot — not forwarded to next(error).
 * @param service Injected discovery service.
 * @param run Per-run snapshot published by the start handler.
 */
function startDiscovery(service: CodeDiscoveryService, run: DiscoverySnapshot): void {
  service
    .discover({
      vehicleId: DEFAULT_VEHICLE_ID,
      onProgress: (p: DidScanProgress) => {
        run.scanned = p.scanned;
        run.total = p.total;
        run.found = p.found;
      }
    })
    .then((report) => {
      run.report = report.toJSON();
      run.found = report.stats.supported; // authoritative final found (§0.4)
      run.running = false;
    })
    .catch((err: unknown) => {
      run.error = err instanceof Error ? err.message : String(err);
      run.running = false; // RF3/CA3: never leaves running:true dangling
    });
}
