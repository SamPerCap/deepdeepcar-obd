import { execAsync, initConnectionTables } from '@/db/database';
import { guestReason } from '@/services/car_data_guard';
import { DISCOVERED_CODES_TABLE } from '@/db/schema';
import {
  DiscoveredCode,
  DiscoveredCodeProps,
  CodeKind,
  CodeStatus
} from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';

interface DiscoveredCodeRow {
  kind: string;
  id: string;
  status: string;
  payload_length: number | null;
  sample_bytes: string | null;
  nrc: number | null;
}

const INSERT_CODE_SQL = `
  INSERT INTO ${DISCOVERED_CODES_TABLE}
    (vehicle_id, ecu_address, kind, id, status, payload_length, sample_bytes, nrc, last_seen_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

/** Rebuilds the props of a DiscoveredCode from a row (null → undefined to keep create consistent). */
function rowToProps(row: DiscoveredCodeRow, ecuAddress: string): DiscoveredCodeProps {
  return {
    kind: row.kind as CodeKind,
    id: row.id,
    ecuAddress,
    status: row.status as CodeStatus,
    payloadLength: row.payload_length ?? undefined,
    sampleBytes: row.sample_bytes ? (JSON.parse(row.sample_bytes) as number[]) : undefined,
    nrc: row.nrc ?? undefined
  };
}

/** Inserts a code of the report. Extracted to keep saveDiscoveryReport ≤20 lines. */
async function insertCode(report: DiscoveryReport, code: DiscoveredCode, now: number): Promise<void> {
  const p = code.toJSON();
  await execAsync(INSERT_CODE_SQL, [
    report.vehicleId,
    report.ecuAddress,
    p.kind,
    p.id,
    p.status,
    p.payloadLength ?? null,
    p.sampleBytes ? JSON.stringify(p.sampleBytes) : null,
    p.nrc ?? null,
    now
  ]);
}

/** Persists the full report for (vehicleId, ecuAddress): DELETE of the pair + INSERT per code. Throws on SQL failure. */
export async function saveDiscoveryReport(report: DiscoveryReport): Promise<void> {
  if (guestReason() !== null) return;
  await initConnectionTables();
  await execAsync(`DELETE FROM ${DISCOVERED_CODES_TABLE} WHERE vehicle_id = ? AND ecu_address = ?`, [
    report.vehicleId,
    report.ecuAddress
  ]);
  const now = Date.now();
  for (const code of report.codes) {
    await insertCode(report, code, now);
  }
}

/** Re-reads the persisted catalog; null if there are no rows for the pair or on SQL error (resilient, loadPinnedWidgets pattern). */
export async function loadDiscoveryReport(
  vehicleId: string,
  ecuAddress: string
): Promise<DiscoveryReport | null> {
  try {
    await initConnectionTables();
    const result = await execAsync(
      `SELECT kind, id, status, payload_length, sample_bytes, nrc FROM ${DISCOVERED_CODES_TABLE} WHERE vehicle_id = ? AND ecu_address = ?`,
      [vehicleId, ecuAddress]
    );
    const rows = result.rows._array as DiscoveredCodeRow[];
    if (rows.length === 0) return null;
    const codes = rows.map((row) => DiscoveredCode.create(rowToProps(row, ecuAddress)));
    return DiscoveryReport.create(vehicleId, ecuAddress, codes);
  } catch {
    return null;
  }
}

interface DiscoveredCodeRowWithEcu extends DiscoveredCodeRow {
  ecu_address: string;
}

/**
 * SPEC 0057: every ECU's report of the vehicle (multi-ECU discovery), engine first,
 * then by address. [] if there is nothing or on SQL error (resilient, like `load`).
 */
export async function loadDiscoveryReports(vehicleId: string): Promise<DiscoveryReport[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(
      `SELECT ecu_address, kind, id, status, payload_length, sample_bytes, nrc FROM ${DISCOVERED_CODES_TABLE} WHERE vehicle_id = ?`,
      [vehicleId]
    );
    const byEcu = new Map<string, DiscoveredCode[]>();
    for (const row of result.rows._array as DiscoveredCodeRowWithEcu[]) {
      const codes = byEcu.get(row.ecu_address) ?? [];
      codes.push(DiscoveredCode.create(rowToProps(row, row.ecu_address)));
      byEcu.set(row.ecu_address, codes);
    }
    return [...byEcu.keys()].sort().map((ecu) => DiscoveryReport.create(vehicleId, ecu, byEcu.get(ecu) ?? []));
  } catch {
    return [];
  }
}

/** Singleton ICodeCatalogRepository that CodeDiscoveryService receives by injection. */
export const discoveryRepository: ICodeCatalogRepository = {
  save: saveDiscoveryReport,
  load: loadDiscoveryReport
};
