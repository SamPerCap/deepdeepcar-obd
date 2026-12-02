export interface HealthStatus {
  status: 'ok';
}

/**
 * Reports overall system health. Currently a lightweight liveness probe;
 * extend with dependency checks (DB, cache) as the system grows, without
 * changing the public contract (OCP).
 */
export class HealthCheckService {
  async check(): Promise<HealthStatus> {
    return { status: 'ok' };
  }
}
