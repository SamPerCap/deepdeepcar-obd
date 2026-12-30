import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { guestReason } from '@/services/car_data_guard';
import { logWarn } from '@/lib/logger';
import { PEDAL_REFS, type PedalCalibration, type PedalRef } from '@/lib/pedal_travel';

/**
 * SPEC 0059 RF3: learned pedal extremes, one JSON per vehicle in app_meta (no new migration):
 * `pedal_calibration:<vehicleId>` → { "PID:49": { minSeen, maxSeen }, "PID:4A": {...} }.
 * Each pedal signal keeps its own calibration (D and E rest at different raw values).
 */
export type PedalCalibrations = Partial<Record<PedalRef, PedalCalibration>>;

export function pedalCalibrationKey(vehicleId: string): string {
  return `pedal_calibration:${vehicleId}`;
}

function percentOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

/** Stored calibrations; {} if none, malformed or on error. Never throws. */
export async function loadPedalCalibrations(vehicleId: string): Promise<PedalCalibrations> {
  try {
    await initConnectionTables();
    const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [pedalCalibrationKey(vehicleId)]);
    const raw = (result.rows._array[0] as { value: string } | undefined)?.value;
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: PedalCalibrations = {};
    for (const ref of PEDAL_REFS) {
      const entry = (parsed as Record<string, unknown>)[ref];
      if (typeof entry !== 'object' || entry === null) continue;
      const { minSeen, maxSeen } = entry as Record<string, unknown>;
      const min = percentOrNull(minSeen);
      const max = percentOrNull(maxSeen);
      if (min !== null && max !== null && min <= max) out[ref] = { minSeen: min, maxSeen: max };
    }
    return out;
  } catch (error) {
    logWarn('pedal_calibration', 'load failed', { error: String(error) });
    return {};
  }
}

/** Write-through; a failure is logged and the UI keeps the in-memory calibration. */
export async function savePedalCalibrations(vehicleId: string, calibrations: PedalCalibrations): Promise<void> {
  if (guestReason() !== null) return;
  try {
    await initConnectionTables();
    await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [
      pedalCalibrationKey(vehicleId),
      JSON.stringify(calibrations)
    ]);
  } catch (error) {
    logWarn('pedal_calibration', 'save failed', { error: String(error) });
  }
}
