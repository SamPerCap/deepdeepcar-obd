/** A `discovered_codes` row as SQLite returns it (only the columns the bundle needs). */
export interface DiscoveredCodeSummaryRow {
  vehicle_id: string;
  ecu_address: string;
  kind: string;
  id: string;
  status: string;
  nrc: number | null;
  last_seen_at: number;
}

export interface DiscoveryEcuSummary {
  vehicleId: string;
  ecu: string;
  lastSeenAt: number;
  /** kind → status → count. */
  counts: Record<string, Record<string, number>>;
  /** `KIND:ID` of every SUPPORTED code, sorted. */
  supported: string[];
  /** Every non-SUPPORTED code with its NRC as a hex byte (null when there was none), sorted by kind/id. */
  rejected: Array<{ kind: string; id: string; status: string; nrc: string | null }>;
}

const hexByte = (n: number | null): string | null =>
  n === null ? null : n.toString(16).toUpperCase().padStart(2, '0');

/** SPEC 0064 RF4 — pure: the persisted discovery result per (vehicle, ECU), in first-seen order. */
export function summarizeDiscovery(rows: readonly DiscoveredCodeSummaryRow[]): DiscoveryEcuSummary[] {
  const groups = new Map<string, DiscoveryEcuSummary>();
  for (const r of rows) {
    const key = `${r.vehicle_id}\u0000${r.ecu_address}`;
    let g = groups.get(key);
    if (!g) {
      g = { vehicleId: r.vehicle_id, ecu: r.ecu_address, lastSeenAt: 0, counts: {}, supported: [], rejected: [] };
      groups.set(key, g);
    }
    g.lastSeenAt = Math.max(g.lastSeenAt, r.last_seen_at);
    const byStatus = (g.counts[r.kind] ??= {});
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (r.status === 'SUPPORTED') g.supported.push(`${r.kind}:${r.id}`);
    else g.rejected.push({ kind: r.kind, id: r.id, status: r.status, nrc: hexByte(r.nrc) });
  }
  return [...groups.values()].map((g) => ({
    ...g,
    supported: [...g.supported].sort(),
    rejected: [...g.rejected].sort((a, b) => (a.kind + a.id).localeCompare(b.kind + b.id))
  }));
}
