jest.mock('expo-file-system', () => ({ cacheDirectory: 'file:///cache/' }));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/services/session_pipe_selector', () => ({ APP_VERSION: '0.1.0' }));
jest.mock('@/services/session_recording_repository', () => ({}));
jest.mock('@/services/log_repository', () => ({ LOG_MAX_ROWS: 20000 }));

import { buildDiagnosticsBundle } from './diagnostics_export';
import type { SessionTrace } from '@/core/value_objects/session_trace';

const VIN = 'VSSZZZ6JZ9R123456';
const VIN_HEX = Buffer.from(VIN, 'ascii').toString('hex').toUpperCase();
const hex = (s: string): string => Buffer.from(s, 'ascii').toString('hex');

describe('buildDiagnosticsBundle (SPEC 0054 CA7)', () => {
  it('includes chronological logs and trace, both without VIN, MAC or absolute date', () => {
    const trace: SessionTrace = {
      header: {
        format: 'ddc-trace',
        version: 1,
        startedAt: '2026-11-28T10:00:00.000Z',
        appVersion: '0.1.0',
        adapter: { address: 'AA:BB:CC:11:22:33' },
        note: ''
      },
      frames: [
        { seq: 0, tMs: 0, dir: 'tx', hex: hex('22F190\r') },
        { seq: 1, tMs: 9, dir: 'rx', hex: hex(`62F190${VIN_HEX}\r\r>`) }
      ]
    };
    const logs = [
      { id: 2, level: 'warn' as const, tag: 'b', message: `vin ${VIN}`, timestamp: 2 },
      { id: 1, level: 'info' as const, tag: 'a', message: 'first', timestamp: 1 }
    ];
    const bundle = buildDiagnosticsBundle(logs, { recordingId: 4, trace }, new Date('2026-11-28T10:11:12Z'));
    const text = JSON.stringify(bundle);
    const decodedFrames = bundle.trace!.trace.frames.map((f) => Buffer.from(f.hex, 'hex').toString('ascii')).join('');
    expect(bundle).toMatchObject({ format: 'ddc-bundle', version: 1, exportedAt: '2026-11-28', appVersion: '0.1.0' });
    expect(bundle.logs.map((l) => l.id)).toEqual([1, 2]);
    expect(text).not.toContain(VIN);
    expect(decodedFrames).not.toContain(VIN_HEX);
    expect(text).not.toContain('AA:BB:CC');
    expect(text).not.toContain('T10:00');
    expect(bundle.trace?.recordingId).toBe(4);
  });

  it('without a recording, trace is null', () => {
    expect(buildDiagnosticsBundle([], null).trace).toBeNull();
  });
});
