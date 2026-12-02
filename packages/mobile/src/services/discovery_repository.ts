import { execAsync, initConnectionTables } from '@/db/database';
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

/** Reconstruye los props de un DiscoveredCode desde una fila (null → undefined para respetar la coherencia de create). */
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

/** Inserta un código del report. Extraído para mantener saveDiscoveryReport ≤20 líneas. */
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

/** Persiste el report completo para (vehicleId, ecuAddress): DELETE del par + INSERT por código. Lanza en fallo SQL. */
export async function saveDiscoveryReport(report: DiscoveryReport): Promise<void> {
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

/** Relee el catálogo persistido; null si no hay filas para el par o ante error SQL (resiliente, patrón loadPinnedWidgets). */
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

/** Singleton ICodeCatalogRepository que el CodeDiscoveryService recibe por inyección. */
export const discoveryRepository: ICodeCatalogRepository = {
  save: saveDiscoveryReport,
  load: loadDiscoveryReport
};
