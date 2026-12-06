import { summarizeDiscovery } from './discovery_summary';

describe('summarizeDiscovery (SPEC 0064 RF4)', () => {
  it('groups per (vehicle, ecu): counts per kind/status, supported ids, rejected with NRC', () => {
    const rows = [
      { vehicle_id: 'v', ecu_address: '7E0', kind: 'PID', id: '0C', status: 'SUPPORTED', nrc: null, last_seen_at: 10 },
      { vehicle_id: 'v', ecu_address: '7E0', kind: 'PID', id: '0D', status: 'SUPPORTED', nrc: null, last_seen_at: 30 },
      { vehicle_id: 'v', ecu_address: '7E0', kind: 'DID', id: 'F190', status: 'NOT_SUPPORTED', nrc: 0x31, last_seen_at: 20 },
      { vehicle_id: 'v', ecu_address: '7E0', kind: 'DID', id: '0010', status: 'LOCKED', nrc: 0x33, last_seen_at: 20 },
      { vehicle_id: 'v', ecu_address: '7E1', kind: 'DID', id: '0030', status: 'SUPPORTED', nrc: null, last_seen_at: 5 }
    ];
    expect(summarizeDiscovery(rows)).toEqual([
      {
        vehicleId: 'v',
        ecu: '7E0',
        lastSeenAt: 30,
        counts: { PID: { SUPPORTED: 2 }, DID: { NOT_SUPPORTED: 1, LOCKED: 1 } },
        supported: ['PID:0C', 'PID:0D'],
        rejected: [
          { kind: 'DID', id: '0010', status: 'LOCKED', nrc: '33' },
          { kind: 'DID', id: 'F190', status: 'NOT_SUPPORTED', nrc: '31' }
        ]
      },
      {
        vehicleId: 'v',
        ecu: '7E1',
        lastSeenAt: 5,
        counts: { DID: { SUPPORTED: 1 } },
        supported: ['DID:0030'],
        rejected: []
      }
    ]);
  });

  it('no rows → empty list', () => {
    expect(summarizeDiscovery([])).toEqual([]);
  });
});
