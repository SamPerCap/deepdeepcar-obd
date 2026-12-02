import type { ObdRequester } from '@/application/services/dtc_service';
import { chooseFuelRoute, decodeSupportedPids, type FuelRoute, type FuelSample } from '@/application/services/fuel_consumption';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logDecision, logWarn } from '@/lib/logger';

/** Reads the bitmaps 01 00 → 20 → 40 (each one only if the previous declares the next). */
export async function readSupportedPids(requester: ObdRequester): Promise<Set<number>> {
  const supported = new Set<number>();
  for (const base of [0x00, 0x20, 0x40]) {
    if (base !== 0x00 && !supported.has(base)) break;
    try {
      const [resp] = await requester.sendAll(Buffer.from([0x01, base]));
      decodeSupportedPids(base, parseMode01Response(resp, base)).forEach((p) => supported.add(p));
    } catch (error) {
      logWarn('trip', 'supported PID bitmap failed', { base, ...errorMeta(error) });
      break;
    }
  }
  return supported;
}

/** SPEC 0051 — decides the consumption route from what the ECU declares and records it. */
export async function detectFuelRoute(requester: ObdRequester): Promise<{ route: FuelRoute | null; supported: Set<number> }> {
  const supported = await readSupportedPids(requester);
  const route = chooseFuelRoute(supported);
  logDecision('trip', {
    rule: 'fuelRoute',
    measured: `PID10=${supported.has(0x10)} 0B=${supported.has(0x0b)} 0F=${supported.has(0x0f)}`,
    threshold: 'MAF si PID 10; si no speed-density (0B+0C+0F)',
    result: route ?? 'none'
  });
  return { route, supported };
}

const u16 = (d: Buffer): number => d.readUInt16BE(0);
const trim = (d: Buffer): number => ((d[0] - 128) * 100) / 128;

async function read(requester: ObdRequester, pid: number, decode: (d: Buffer) => number): Promise<number | null> {
  try {
    const [resp] = await requester.sendAll(Buffer.from([0x01, pid]));
    return decode(parseMode01Response(resp, pid));
  } catch (error) {
    logWarn('trip', 'fuel sample read failed', { pid, ...errorMeta(error) });
    return null;
  }
}

/** A sample with only the PIDs the route asks for (and the supported ones). */
export async function readFuelSample(requester: ObdRequester, route: FuelRoute, supported: ReadonlySet<number>, tMs: number): Promise<FuelSample> {
  const has = (p: number): boolean => supported.has(p);
  const speedKmh = await read(requester, 0x0d, (d) => d[0]);
  const rpm = await read(requester, 0x0c, (d) => u16(d) / 4);
  const mafGPerS = route === 'maf' ? await read(requester, 0x10, (d) => u16(d) / 100) : null;
  const mapKPa = route === 'speedDensity' ? await read(requester, 0x0b, (d) => d[0]) : null;
  const iatC = route === 'speedDensity' ? await read(requester, 0x0f, (d) => d[0] - 40) : null;
  const stft = has(0x06) ? await read(requester, 0x06, trim) : null;
  const ltft = has(0x07) ? await read(requester, 0x07, trim) : null;
  const trimPct = stft === null && ltft === null ? null : (stft ?? 0) + (ltft ?? 0);
  // Audit P1-6: fuel system status (overrun cut-off) and commanded lambda (enrichment), if the ECU declares them.
  const fuelStatus = has(0x03) ? await read(requester, 0x03, (d) => d[0]) : null;
  const lambda = has(0x44) ? await read(requester, 0x44, (d) => (u16(d) * 2) / 65536) : null;
  return { tMs, speedKmh, rpm, mafGPerS, mapKPa, iatC, trimPct, fuelStatus, lambda };
}

export const TRIP_SAMPLE_MS = 2000;
export const DEFAULT_FUEL_PRICE = 1.6; // €/L, editable on screen

export const TRIP_DISCLAIMER =
  'Estimación. Con caudalímetro (PID 10) suele quedar a ±10 % de la realidad; sin él se calcula por presión de admisión ' +
  'con una cilindrada de 1,0 L y un rendimiento volumétrico supuesto, y el error puede ser mayor (sobre todo con turbo). ' +
  'Compáralo con tus repostajes.';
