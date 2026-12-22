import type { StudyEntry, StudyRecord } from '@/lib/study_plan';
import { TIER_TARGET_MS, type PlannedPeriods, type SignalScheduler, type TripTier } from '@/lib/trip_scheduler';
import { pollTarget } from '@/lib/poll_plan';

/**
 * SPEC 0083 RF2 — scheduler of a study trip. Instead of spreading the link over every signal it reads
 * blocks «rpm, manifold pressure, up to 4 unknown codes», so each unknown value has its references a
 * few reads away, and stays on a small group until every code of it has TARGET_READS reads. Pure.
 */

/** Successful reads of a code before its group can end. */
export const TARGET_READS = 40;
/** Speed and fuel rate: slower than in a normal trip, well under the 20 s gap trip consumption bridges. */
export const STUDY_CRITICAL_MS = 5000;
export const STUDY_MEDIUM_MS = 60_000;
export const CODES_PER_BLOCK = 4;
/** Consecutive failures after which a code leaves the study for this connection. */
export const DROP_AFTER_FAILS = 3;
/** Wait when there is nothing at all to read. */
const IDLE_WAIT_MS = 1000;

export interface StudySchedulerOptions {
  readonly startAt: number;
  readonly critical: readonly string[];
  /** Read at the head of every block. */
  readonly block: readonly string[];
  readonly medium: readonly string[];
  readonly groups: readonly (readonly string[])[];
}

/** One pass over a group, times relative to the trip start (`endMs` null while it runs). */
export interface StudyGroupRun {
  readonly refs: readonly string[];
  readonly startMs: number;
  readonly endMs: number | null;
}

export interface StudyProgress {
  /** Ordinal of the running group, from 1. */
  readonly group: number;
  /** Codes with TARGET_READS reads or more. */
  readonly studied: number;
  /** Candidates that still need reads (dropped ones do not count). */
  readonly remaining: number;
}

interface Code {
  n: number;
  /** Reads in the current pass over its group. */
  pass: number;
  fails: number;
  first: number | string | null;
  changed: boolean;
}

export class StudyScheduler implements SignalScheduler {
  private readonly codes = new Map<string, Code>();
  private readonly due = new Map<string, number>();
  private readonly out = new Set<string>();
  private readonly runs: { refs: readonly string[]; startMs: number; endMs: number | null }[] = [];
  private index = 0;
  private mediumLast = false;

  constructor(private readonly o: StudySchedulerOptions) {
    for (const ref of o.groups.flat()) this.codes.set(ref, { n: 0, pass: 0, fails: 0, first: null, changed: false });
    for (const ref of o.critical) this.due.set(ref, o.startAt);
    // Spread over one period, like the medium tier of a normal trip.
    o.medium.forEach((ref, k) => this.due.set(ref, o.startAt + Math.floor((STUDY_MEDIUM_MS * k) / o.medium.length)));
    if (o.groups.length > 0) this.runs.push({ refs: o.groups[0], startMs: 0, endMs: null });
  }

  private live(refs: readonly string[]): string[] {
    return refs.filter((r) => !this.out.has(r));
  }

  private overdue(refs: readonly string[], now: number): string[] {
    const at = (r: string): number => this.due.get(r) as number;
    return this.live(refs).filter((r) => at(r) <= now).sort((a, b) => at(a) - at(b));
  }

  next(now: number): { batch: string[]; waitMs: number } {
    const critical = this.overdue(this.o.critical, now);
    if (critical.length > 0) return { batch: critical, waitMs: 0 };
    // One slow reference between two blocks at most, so they never pile up in front of the study.
    const medium = this.mediumLast ? [] : this.overdue(this.o.medium, now).slice(0, 1);
    this.mediumLast = medium.length > 0;
    if (medium.length > 0) return { batch: medium, waitMs: 0 };
    this.rotate(now);
    const block = [...this.live(this.o.block), ...this.studyBlock()];
    return block.length > 0 ? { batch: block, waitMs: 0 } : { batch: [], waitMs: IDLE_WAIT_MS };
  }

  /** The least read codes of the group, all on the header of the first one. */
  private studyBlock(): string[] {
    const group = this.live(this.o.groups[this.index] ?? []);
    const pass = (r: string): number => (this.codes.get(r) as Code).pass;
    const ordered = group.map((ref, i) => ({ ref, i })).sort((a, b) => pass(a.ref) - pass(b.ref) || a.i - b.i);
    if (ordered.length === 0) return [];
    const target = pollTarget(ordered[0].ref);
    return ordered.filter(({ ref }) => pollTarget(ref) === target).slice(0, CODES_PER_BLOCK).map(({ ref }) => ref);
  }

  /** Moves to the next group that still has codes when the current one is complete; after the last, the first. */
  private rotate(now: number): void {
    const { groups } = this.o;
    const complete = (refs: readonly string[]): boolean => this.live(refs).every((r) => (this.codes.get(r) as Code).pass >= TARGET_READS);
    if (groups.length === 0 || !complete(groups[this.index])) return;
    for (let k = 1; k <= groups.length; k++) {
      const i = (this.index + k) % groups.length;
      if (this.live(groups[i]).length === 0) continue;
      const at = now - this.o.startAt;
      this.runs[this.runs.length - 1].endMs = at;
      this.index = i;
      for (const ref of groups[i]) (this.codes.get(ref) as Code).pass = 0;
      this.runs.push({ refs: groups[i], startMs: at, endMs: null });
      return;
    }
  }

  markRead(ref: string, t: number): void {
    if (!this.due.has(ref)) return;
    this.due.set(ref, t + (this.o.critical.includes(ref) ? STUDY_CRITICAL_MS : STUDY_MEDIUM_MS));
  }

  /** Outcome of a read: counts it, notices a change, and drops a code that keeps failing. */
  observe(ref: string, ok: boolean, raw: number | string | null): void {
    const code = this.codes.get(ref);
    if (!code) return;
    if (!ok) {
      if (++code.fails >= DROP_AFTER_FAILS) this.out.add(ref);
      return;
    }
    code.fails = 0;
    code.n++;
    code.pass++;
    if (code.first === null) code.first = raw;
    else if (raw !== code.first) code.changed = true;
  }

  skip(ref: string): void {
    this.out.add(ref);
  }

  unskipAll(): void {
    this.out.clear();
    for (const code of this.codes.values()) code.fails = 0;
  }

  activeCount(): number {
    return this.live([...new Set([...this.o.critical, ...this.o.block, ...this.o.medium, ...this.codes.keys()])]).length;
  }

  /** Passes over the groups so far, the running one last. */
  groups(): readonly StudyGroupRun[] {
    return this.runs.map((r) => ({ ...r }));
  }

  progress(): StudyProgress {
    const all = [...this.codes.entries()];
    const studied = all.filter(([, c]) => c.n >= TARGET_READS).length;
    return { group: this.runs.length, studied, remaining: all.filter(([ref, c]) => c.n < TARGET_READS && !this.out.has(ref)).length };
  }

  /** What this trip learnt about each code it read. */
  record(): StudyRecord {
    const out: Record<string, StudyEntry> = {};
    for (const [ref, c] of this.codes) if (c.n > 0) out[ref] = { n: c.n, changed: c.changed };
    return out;
  }

  /** Fixed periods; study blocks fill whatever time is left, so `fast` and `slow` are only nominal. */
  currentPeriods(): PlannedPeriods {
    return { ...TIER_TARGET_MS, medium: STUDY_MEDIUM_MS, critical: STUDY_CRITICAL_MS };
  }

  criticalPeriod(): number {
    return STUDY_CRITICAL_MS;
  }

  setPackSize(): void {
    /* blocks have a fixed shape */
  }

  /** The background sweep is paused during a study trip, so there is no lateness to report. */
  maxLag(_now: number, _tier?: TripTier): number {
    return 0;
  }
}
