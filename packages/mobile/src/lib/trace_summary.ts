import { type SessionTrace } from '@/core/value_objects/session_trace';

/** Distinct commands kept per summary; the rest only count in `droppedCommands`. */
export const MAX_SUMMARY_COMMANDS = 200;

/** ELM327 error replies (no ECU data). */
const ELM_ERRORS = ['CAN ERROR', 'BUS INIT', 'BUS ERROR', 'UNABLE TO CONNECT', 'STOPPED', 'BUFFER FULL', 'FB ERROR', 'DATA ERROR', 'RX ERROR'];

export interface CommandStats {
  n: number;
  ok: number;
  noData: number;
  /** NRC hex byte → count. */
  nrc: Record<string, number>;
  /** ELM error text → count. */
  error: Record<string, number>;
  timeout: number;
  other: number;
  latMsP50: number | null;
  latMsMax: number | null;
}

export interface AdapterInfo {
  banner?: string;
  description?: string;
  protocol?: string;
}

export interface TraceSummary {
  durationMs: number;
  frames: number;
  requests: number;
  opens: number;
  closes: number;
  drains: number;
  commands: Record<string, CommandStats>;
  droppedCommands: number;
  adapter: AdapterInfo;
}

const ascii = (hex: string): string => Buffer.from(hex, 'hex').toString('latin1');
const cleanText = (text: string): string => text.replace(/>/g, '').replace(/\s+/g, ' ').trim();

type Outcome = { kind: 'ok' | 'noData' | 'other' | 'timeout' } | { kind: 'nrc' | 'error'; key: string };

/** Classifies an rx for command `cmd` (normalised, no spaces). */
function classify(cmd: string, rx: string): Outcome {
  const text = rx.toUpperCase();
  if (text.includes('NO DATA')) return { kind: 'noData' };
  const elm = ELM_ERRORS.find((e) => text.includes(e));
  if (elm) return { kind: 'error', key: elm };
  const errCode = /\bERR[0-9A-F]*\b/.exec(text);
  if (errCode) return { kind: 'error', key: errCode[0] };
  if (/^\s*\?/.test(text.replace(/>/g, ''))) return { kind: 'error', key: '?' };
  if (cmd.startsWith('AT')) return { kind: 'ok' };
  const svc = cmd.slice(0, 2);
  if (!/^[0-9A-F]{2}$/.test(svc)) return { kind: 'other' };
  const compact = text.replace(/[^0-9A-F]/g, '');
  const nrc = new RegExp(`7F${svc}([0-9A-F]{2})`).exec(compact);
  if (nrc) return { kind: 'nrc', key: nrc[1] };
  const positive = ((parseInt(svc, 16) + 0x40) & 0xff).toString(16).toUpperCase().padStart(2, '0');
  return compact.includes(positive) ? { kind: 'ok' } : { kind: 'other' };
}

function emptyStats(): CommandStats {
  return { n: 0, ok: 0, noData: 0, nrc: {}, error: {}, timeout: 0, other: 0, latMsP50: null, latMsMax: null };
}

function captureAdapter(adapter: AdapterInfo, cmd: string, rx: string): void {
  const value = cleanText(rx);
  if (!value || value === '?') return;
  if (cmd === 'ATZ' || cmd === 'ATI') adapter.banner = value;
  else if (cmd === 'AT@1') adapter.description = value;
  else if (cmd === 'ATDP' || cmd === 'ATDPN') adapter.protocol = value;
}

/**
 * SPEC 0064 RF2 — pure per-session summary of an ELM327 trace: requests and
 * outcome per command (ok / NO DATA / NRC / ELM error / timeout), tx→rx latency
 * and the adapter identification seen on the wire. A tx with no rx before the
 * next tx or close is a timeout.
 */
export function summarizeTrace(trace: SessionTrace): TraceSummary {
  const s: TraceSummary = {
    durationMs: trace.frames.reduce((m, f) => Math.max(m, f.tMs), 0),
    frames: trace.frames.length,
    requests: 0,
    opens: 0,
    closes: 0,
    drains: 0,
    commands: {},
    droppedCommands: 0,
    adapter: {}
  };
  const latencies = new Map<string, number[]>();
  let pending: { cmd: string; tMs: number; stats: CommandStats | null } | null = null;
  const settleTimeout = (): void => {
    if (pending?.stats) pending.stats.timeout++;
    pending = null;
  };
  for (const frame of trace.frames) {
    if (frame.dir === 'tx') {
      settleTimeout();
      const cmd = ascii(frame.hex).toUpperCase().replace(/\s/g, '');
      s.requests++;
      let stats: CommandStats | null = s.commands[cmd] ?? null;
      if (!stats && Object.keys(s.commands).length < MAX_SUMMARY_COMMANDS) {
        stats = emptyStats();
        s.commands[cmd] = stats;
      } else if (!stats) s.droppedCommands++;
      if (stats) stats.n++;
      pending = { cmd, tMs: frame.tMs, stats };
    } else if (frame.dir === 'rx') {
      if (!pending) continue;
      const rx = ascii(frame.hex);
      const { cmd, stats } = pending;
      if (stats) {
        const outcome = classify(cmd, rx);
        if (outcome.kind === 'nrc' || outcome.kind === 'error') {
          stats[outcome.kind][outcome.key] = (stats[outcome.kind][outcome.key] ?? 0) + 1;
        } else stats[outcome.kind]++;
        const list = latencies.get(cmd) ?? [];
        list.push(frame.tMs - pending.tMs);
        latencies.set(cmd, list);
      }
      if (cmd.startsWith('AT')) captureAdapter(s.adapter, cmd, rx);
      pending = null;
    } else {
      if (frame.dir === 'close') settleTimeout();
      if (frame.dir === 'open') s.opens++;
      else if (frame.dir === 'close') s.closes++;
      else s.drains++;
    }
  }
  for (const [cmd, list] of latencies) {
    const sorted = [...list].sort((a, b) => a - b);
    s.commands[cmd].latMsP50 = sorted[Math.floor((sorted.length - 1) / 2)];
    s.commands[cmd].latMsMax = sorted[sorted.length - 1];
  }
  return s;
}
