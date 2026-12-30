#!/usr/bin/env python3
"""Candidate meanings of unknown ECU codes, from exported trips (SPEC 0083 RF8).

Compares every uncatalogued numeric code of a `ddc-trip` file with the signals whose formula is known.
Study trips («Investigar códigos») are what it is made for; a normal trip rarely has enough reads.

Usage (from the repo root):
  python scripts/identify_codes.py ddc-trip-13.json [ddc-trip-14.json ...]
  python scripts/identify_codes.py --self-test

How a match is accepted:
  - each read is paired with the reference interpolated at the same instant, only between two reads of
    the reference that are close together (10 s; 60 s for slow signals such as temperatures);
  - usual VAG formulas are tried as they are; a free line is fitted on half of the trip (alternate
    blocks of time) and scored on the other half;
  - the same search runs on 100 copies with the blocks of time shuffled. Neighbouring reads look alike,
    so shuffling single reads would make chance matches look rarer than they are. A match must beat
    the best result of every copy;
  - a code that only goes up (or down) resembles anything that drifts, so it is accepted only with a
    usual formula as it is (a temperature while the car warms up), never with a free line.
A match is a hypothesis: many engine signals rise and fall together, so every reference that fits is
listed. After reviewing it (ideally with a second trip), add it by hand to scripts/ecu_hypotheses.json.
"""
import argparse
import bisect
import json
import math
import random
import sys

MIN_PAIRS = 20
# On synthetic 12-minute groups (40 reads per code, 4 references) 0.8 finds 150 of 180 planted copies and
# accepts 1 of 360 decoys; 0.9 finds 121 and accepts none; 0.6 finds 168 and accepts 13.
MIN_R2 = 0.8
# A code that only drifts must fit a usual formula this well.
USUAL_R2 = 0.95
SHUFFLES = 100
BLOCKS = 12
FAST_GAP_MS = 10_000
SLOW_GAP_MS = 60_000
SLOW_UNITS = {'°C', 'L', 'V', 'km'}
FORMULAS = {
    'X': (1, 0), 'X / 2': (1 / 2, 0), 'X / 4': (1 / 4, 0), 'X / 8': (1 / 8, 0), 'X / 10': (1 / 10, 0),
    'X / 100': (1 / 100, 0), 'X / 128': (1 / 128, 0), 'X / 1000': (1 / 1000, 0), 'X - 40': (1, -40),
    'X * 0.75 - 48': (0.75, -48), 'X / 10 - 40': (1 / 10, -40), 'X / 10 - 273.15': (1 / 10, -273.15),
    'X * 100 / 255': (100 / 255, 0),
}


def decoder(signal, raws):
    """Raw integer -> value, or None without a linear formula. The answer may be longer than the formula reads."""
    d = signal.get('decode')
    if not d or d.get('type') != 'BYTES_LINEAR':
        return None
    size = d.get('bytes') or signal.get('bytes') or 1
    # Older files declare the formula's length, or none: the largest value shows the real one.
    needed = max(((raw.bit_length() + 7) // 8 for raw in raws if isinstance(raw, int)), default=0)
    unread_bits = 8 * (max(size, signal.get('bytes') or 0, needed) - size)

    def value(raw):
        if not isinstance(raw, int):
            return None
        lead = raw >> unread_bits
        v = signed(lead, size) if d.get('signed') else lead
        return v * d.get('mul', 1) / d.get('div', 1) + d.get('offset', 0)
    return value


def signed(raw, size):
    return raw - (1 << (8 * size)) if raw >= 1 << (8 * size - 1) else raw


def load(path):
    """(known, unknown): {ref: {'t', 'v', 'unit', 'name'}} and {ref: {'t', 'v', 'bytes'}}, times in ms."""
    with open(path, encoding='utf-8') as f:
        trip = json.load(f)
    if trip.get('format') != 'ddc-trip':
        raise SystemExit(f'{path}: not a ddc-trip file')
    known, unknown = {}, {}
    for signal, series in zip(trip['signals'], trip['series']):
        t, times = 0, []
        for dt in series['t']:
            t += dt
            times.append(t)
        size = signal.get('bytes')
        decode = decoder(signal, series['v'])
        if decode:
            pairs = [(a, decode(b)) for a, b in zip(times, series['v'])]
            pairs = [p for p in pairs if p[1] is not None]
            known[signal['ref']] = {'t': [p[0] for p in pairs], 'v': [p[1] for p in pairs],
                                    'unit': signal.get('unit') or '', 'name': signal.get('name') or signal['ref']}
        elif signal.get('decode') is None and size in (1, 2, 3, 4) and all(isinstance(v, int) for v in series['v']):
            unknown[signal['ref']] = {'t': times, 'v': series['v'], 'bytes': size}
    return known, unknown


def at(ref, t):
    """Reference interpolated at t; None when the reads around it are too far apart."""
    times = ref['t']
    i = bisect.bisect_left(times, t)
    if i < len(times) and times[i] == t:
        return ref['v'][i]
    if i == 0 or i == len(times):
        return None
    a, b = times[i - 1], times[i]
    if b - a > (SLOW_GAP_MS * 2 if ref['unit'] in SLOW_UNITS else FAST_GAP_MS):
        return None
    return ref['v'][i - 1] + (ref['v'][i] - ref['v'][i - 1]) * (t - a) / (b - a)


def r2(predicted, actual):
    mean = sum(actual) / len(actual)
    total = sum((y - mean) ** 2 for y in actual)
    if total <= 0:
        return -math.inf
    return 1 - sum((y - p) ** 2 for p, y in zip(predicted, actual)) / total


def fit(xs, ys):
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return None
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    return slope, my - slope * mx


def halves(values):
    """Alternate blocks of consecutive reads as two lists, so neighbours do not sit on both sides."""
    size = max(1, len(values) // BLOCKS)
    return [[v for i, v in enumerate(values) if (i // size) % 2 == k] for k in (0, 1)]


def line_score(xs, ys):
    """Worse half of a two-way split: fit on one half, score on the other, and the other way round."""
    (xa, xb), (ya, yb) = halves(xs), halves(ys)
    if len(set(xa)) < 2 or len(set(xb)) < 2:
        return -math.inf
    worst = math.inf
    for x1, y1, x2, y2 in ((xa, ya, xb, yb), (xb, yb, xa, ya)):
        slope, offset = fit(x1, y1)
        worst = min(worst, r2([slope * x + offset for x in x2], y2))
    return worst


def shuffled(values, rng):
    """Blocks of consecutive reads in another order, each block kept whole; the whole also shifted."""
    size = max(1, len(values) // BLOCKS)
    blocks = [values[i:i + size] for i in range(0, len(values), size)]
    order = blocks[:]
    while order == blocks and len(blocks) > 1:
        rng.shuffle(order)
    flat = [v for b in order for v in b]
    k = rng.randrange(len(flat))
    return flat[k:] + flat[:k]


def pair(trips, code, ref):
    xs, ys = [], []
    for known, unknown in trips:
        if code not in unknown or ref not in known:
            continue
        for t, v in zip(unknown[code]['t'], unknown[code]['v']):
            y = at(known[ref], t)
            if y is not None:
                xs.append(v)
                ys.append(y)
    return xs, ys


def counter(trips, code):
    """True for a value that never goes down (or never up): a counter, or a temperature warming up."""
    series = [u[code]['v'] for _, u in trips if code in u]
    steps = [b - a for s in series for a, b in zip(s, s[1:])]
    moving = [d for d in steps if d != 0]
    return bool(moving) and (all(d > 0 for d in moving) or all(d < 0 for d in moving))


def identify(trips, rng=None, shuffles=SHUFFLES):
    """{'matches': {code: [...]}, 'constant': [...], 'counter': [...], 'few': [...], 'none': [...]}"""
    rng = rng or random.Random(83)
    codes = sorted({c for _, u in trips for c in u})
    refs = sorted({r for k, _ in trips for r in k})
    out = {'matches': {}, 'constant': [], 'counter': [], 'few': [], 'none': []}
    for code in codes:
        values = [v for _, u in trips if code in u for v in u[code]['v']]
        size = next(u[code]['bytes'] for _, u in trips if code in u)
        if len(values) < MIN_PAIRS:
            out['few'].append(code)
            continue
        if len(set(values)) == 1:
            out['constant'].append(code)
            continue
        drifts = counter(trips, code)
        found = []
        for ref in refs:
            xs, ys = pair(trips, code, ref)
            if len(xs) < MIN_PAIRS or len(set(xs)) < 2 or len(set(ys)) < 3:
                continue
            forms = [('', xs)]
            if any(x >= 1 << (8 * size - 1) for x in xs):
                forms.append((' (signed)', [signed(x, size) for x in xs]))
            for tag, vs in forms:
                score = line_score(vs, ys)
                if score < MIN_R2:
                    continue
                if any(line_score(shuffled(vs, rng), ys) >= score for _ in range(shuffles)):
                    continue
                slope, offset = fit(vs, ys)
                formula = f'X * {slope:.4g} {"+" if offset >= 0 else "-"} {abs(offset):.4g}'
                usual = [(r2([m * x + b for x in vs], ys), name) for name, (m, b) in FORMULAS.items()]
                best = max(usual)
                is_usual = best[0] >= (USUAL_R2 if drifts else score - 0.02)
                if drifts and not is_usual:
                    continue
                if is_usual:
                    formula = best[1]
                unit = next(k[ref]['unit'] for k, _ in trips if ref in k)
                name = next(k[ref]['name'] for k, _ in trips if ref in k)
                found.append({'ref': ref, 'name': name, 'unit': unit, 'formula': formula + tag,
                              'usual': is_usual, 'r2': round(score, 3), 'pairs': len(xs)})
        if found:
            out['matches'][code] = sorted(found, key=lambda f: (-f['r2'], f['ref']))
        else:
            out['counter' if drifts else 'none'].append(code)
    return out


def report(result):
    for code, found in result['matches'].items():
        print(code)
        for f in found:
            kind = 'usual formula' if f['usual'] else 'free fit'
            print(f"  {f['r2']:.3f}  {f['name']} [{f['ref']}]  {f['formula']}  {f['unit']}  ({kind}, {f['pairs']} pairs)")
    print(f"\n{len(result['matches'])} with a match; {len(result['none'])} without; {len(result['constant'])} never changed; "
          f"{len(result['counter'])} only go up or down; {len(result['few'])} with fewer than {MIN_PAIRS} reads")


def decode_test():
    """The formula reads the leading bytes of the answer (docs/TRIP_FORMAT.md), not the whole integer."""
    lambda_v = {'type': 'BYTES_LINEAR', 'bytes': 1, 'mul': 5, 'div': 1, 'offset': 0}
    rpm = {'type': 'BYTES_LINEAR', 'bytes': 2, 'mul': 1, 'div': 4, 'offset': 0}
    signed_byte = {'type': 'BYTES_LINEAR', 'bytes': 1, 'mul': 1, 'div': 1, 'offset': 0, 'signed': True}
    cases = [
        ('one byte of two', lambda_v, 2, [0x8E7D, 0x0080], [710, 0]),
        ('length declared too small', lambda_v, 1, [0x8E7D, 0x0080], [710, 0]),
        ('length unknown', lambda_v, None, [0x8E7D, 0x0080], [710, 0]),
        ('whole answer', rpm, 2, [0x1AF8, 0], [1726, 0]),
        ('signed leading byte', signed_byte, 2, [0xFF00, 0x01FF], [-1, 1]),
    ]
    for name, decode, size, raws, want in cases:
        value = decoder({'decode': decode, 'bytes': size}, raws)
        got = [value(raw) for raw in raws]
        if got != want:
            raise SystemExit(f'self-test FAILED: {name}\n  got  {got}\n  want {want}')


def self_test():
    """Synthetic 40-minute study trip with planted codes and decoys."""
    decode_test()
    rng = random.Random(7)

    def walk(lo, hi, step, seconds=2400):
        v, out = (lo + hi) / 2, []
        for _ in range(seconds):
            v = min(hi, max(lo, v + rng.gauss(0, step)))
            out.append(v)
        return out
    rpm, torque, noise = walk(800, 4000, 120), walk(-60, 180, 15), walk(0, 60000, 2500)
    temp = [20 + 70 * (1 - math.exp(-s / 500)) + 4 * math.sin(s / 90) for s in range(2400)]
    oil = [15 + 80 * (1 - math.exp(-s / 700)) for s in range(2400)]  # only goes up

    def samples(series, start, every):
        return [(s * 1000, series[s]) for s in range(start, 2400, every)]
    u16 = lambda v: int(round(v)) & 0xFFFF
    known = lambda ref, name, unit, series, start, every: (ref, {'t': [t for t, _ in samples(series, start, every)], 'v': [v for _, v in samples(series, start, every)], 'unit': unit, 'name': name})
    refs = dict([known('PID:0C', 'rpm', 'rpm', rpm, 0, 5), known('DID:1010', 'torque', 'Nm', torque, 1, 5), known('PID:05', 'coolant', '°C', temp, 2, 60),
                 known('DID:11BD', 'oil', '°C', oil, 4, 60)])

    def unknown(series, start, encode, size):
        got = samples(series, start, 20)
        return {'t': [t for t, _ in got], 'v': [encode(v) for _, v in got], 'bytes': size}
    codes = {
        'DID:A001': unknown(rpm, 2, lambda v: u16(v * 4), 2),
        'DID:A002': unknown(temp, 3, lambda v: int(round((v + 48) / 0.75)), 1),
        'DID:A003': unknown(torque, 3, lambda v: u16(v * 10), 2),
        'DID:A004': unknown(oil, 3, lambda v: u16((v + 273.15) * 10), 2),
        'DID:B001': unknown(noise, 4, u16, 2),
        'DID:B002': unknown(noise, 4, lambda v: 7, 1),
        'DID:B003': unknown(list(range(2400)), 4, int, 2),
        'DID:B004': {'t': [1000, 2000], 'v': [1, 2], 'bytes': 1},
    }
    got = identify([(refs, codes)], random.Random(1))
    top = {c: (f[0]['ref'], f[0]['formula']) for c, f in got['matches'].items()}
    want = {'DID:A001': ('PID:0C', 'X / 4'), 'DID:A002': ('PID:05', 'X * 0.75 - 48'), 'DID:A003': ('DID:1010', 'X / 10 (signed)'),
            'DID:A004': ('DID:11BD', 'X / 10 - 273.15')}
    rest = {k: got[k] for k in ('none', 'constant', 'counter', 'few')}
    want_rest = {'none': ['DID:B001'], 'constant': ['DID:B002'], 'counter': ['DID:B003'], 'few': ['DID:B004']}
    if top != want or rest != want_rest:
        report(got)
        raise SystemExit(f'self-test FAILED\n  got  {top} {rest}\n  want {want} {want_rest}')
    print('self-test OK: 4 planted codes found, 4 decoys rejected')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('trips', nargs='*')
    parser.add_argument('--self-test', action='store_true')
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    if not args.trips:
        parser.error('give at least one trip file, or --self-test')
    report(identify([load(p) for p in args.trips]))


if __name__ == '__main__':
    main()
