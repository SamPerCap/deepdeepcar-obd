import { execAsync, initConnectionTables } from '@/db/database';
import { HEALTH_BASELINES_TABLE } from '@/db/schema';
import type { DriftMetric } from '@/application/services/drift_detection';
import type { HealthCheckResult } from '@/application/services/health_check_service';
import { guestReason } from '@/services/car_data_guard';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/** Points kept per metric (the purge is only called from saveBaselinePoints, §36). */
export const MAX_POINTS_PER_METRIC = 200;

const CHECK_TO_METRIC: Readonly<Record<string, DriftMetric>> = {
  batteryRest: 'restVoltage',
  charging: 'chargeVoltage',
  fuelTrim: 'fuelTrim',
  thermostat: 'warmCoolantMax'
};

/** SPEC 0052 — baseline points from a check: only checks with a measured value and not grey. */
export function baselinePointsFrom(result: HealthCheckResult): Partial<Record<DriftMetric, number>> {
  const out: Partial<Record<DriftMetric, number>> = {};
  for (const c of result.checks) {
    const metric = CHECK_TO_METRIC[c.id];
    if (metric && c.measured !== null && c.traffic !== 'grey') out[metric] = c.measured;
  }
  return out;
}

export async function saveBaselinePoints(points: Partial<Record<DriftMetric, number>>, now: number = Date.now()): Promise<void> {
  if (guestReason() !== null) return;
  try {
    await initConnectionTables();
    for (const [metric, value] of Object.entries(points)) {
      await execAsync(`INSERT INTO ${HEALTH_BASELINES_TABLE} (created_at, metric, value) VALUES (?, ?, ?)`, [now, metric, value]);
      await execAsync(
        `DELETE FROM ${HEALTH_BASELINES_TABLE} WHERE metric = ? AND id NOT IN (SELECT id FROM ${HEALTH_BASELINES_TABLE} WHERE metric = ? ORDER BY id DESC LIMIT ?)`,
        [metric, metric, MAX_POINTS_PER_METRIC]
      );
    }
    logInfo('baseline_repository', 'baseline points saved', { metrics: Object.keys(points) });
  } catch (error) {
    logWarn('baseline_repository', 'save failed', errorMeta(error));
  }
}

/** Chronological series per metric. Resilient: {} on SQL failure. */
export async function loadBaselineSeries(): Promise<Partial<Record<DriftMetric, number[]>>> {
  try {
    await initConnectionTables();
    const result = await execAsync(`SELECT metric, value FROM ${HEALTH_BASELINES_TABLE} ORDER BY id ASC`);
    const out: Partial<Record<DriftMetric, number[]>> = {};
    for (const row of result.rows._array as Array<{ metric: DriftMetric; value: number }>) {
      (out[row.metric] ??= []).push(row.value);
    }
    return out;
  } catch (error) {
    logWarn('baseline_repository', 'load failed', errorMeta(error));
    return {};
  }
}

/**
 * P1-7 — re-anchors the baseline: deletes the saved points (all metrics or one) to
 * start from scratch after a repair or a battery change. Returns false on failure.
 */
export async function resetBaseline(metric?: DriftMetric): Promise<boolean> {
  try {
    await initConnectionTables();
    if (metric) await execAsync(`DELETE FROM ${HEALTH_BASELINES_TABLE} WHERE metric = ?`, [metric]);
    else await execAsync(`DELETE FROM ${HEALTH_BASELINES_TABLE}`);
    logInfo('baseline_repository', 'baseline reset', { metric: metric ?? 'all' });
    return true;
  } catch (error) {
    logWarn('baseline_repository', 'reset failed', errorMeta(error));
    return false;
  }
}
