#!/usr/bin/env python3
"""Candidate formulas for VAG DIDs the car answers but the catalogs do not decode (SPEC 0085).

  python -I scripts/vag_candidates.py build --pack <obdb-packs.z> [--check]
  python -I scripts/vag_candidates.py verify --trip ddc-trip-N.json [...]

build   reads the OBDb pack (CC BY-SA 4.0, as converted by Caruspex) and
        scripts/vag_candidate_decisions.json, writes the bundled vag_candidate_catalog.json.
        Same input, same bytes out. --check only compares with the file on disk.
verify  repeats the comparison behind every `evidence` with exported trips and flags values outside
        their range. Prints codes and verdicts, writes nothing.
"""
import argparse
import bisect
import collections
import hashlib
import json
import re
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INFRA = ROOT / 'packages/mobile/src/infrastructure'
OUT = INFRA / 'vag_candidate_catalog.json'
DECISIONS = ROOT / 'scripts/vag_candidate_decisions.json'
CODES = ROOT / 'docs/ecu_codes.json'
CATALOGS = ['obd_standard_catalog.json', 'obdb_did_catalog.json', 'vag_did_catalog.json']
ENGINE = '7E0'
VAG = {'Seat', 'SEAT', 'Volkswagen', 'VW', 'Audi', 'Skoda', 'Škoda', 'Cupra', 'CUPRA'}
ATTRIBUTION = ('Data: OBDb contributors (github.com/OBDb), CC BY-SA 4.0 (creativecommons.org/licenses/by-sa/4.0), via the Caruspex '
               'conversion. Changes: selected, reduced to linear formulas, translated and given a validation state.')

# A confirmed formula agrees with a known signal in at least this many reads close in time, all within
# the tolerance, while the known signal moves by at least this many tolerances.
MIN_PAIRS = 3
MIN_SPREAD = 3

REASONS = {
    'noref': 'Los valores son posibles, pero no hay otra señal de este coche con la que compararlos.',
    'constant': 'No ha cambiado en ningún viaje, así que no se puede comprobar.',
    'zero': 'Siempre ha dado cero, así que no se puede comprobar.',
    'never': 'El coche dice que tiene este dato, pero todavía no se ha leído ningún valor.',
    'cylinder': 'El nombre habla de un cilindro o inyector que este motor de 3 cilindros no tiene.',
    'diesel': 'El nombre es de un motor diésel o de su filtro de partículas, y este motor es de gasolina.',
    'ea888': 'El nombre es de otro motor (EA888).',
    'hybrid': 'El nombre es de la batería de un híbrido, y este coche no lo es.',
}


# ---- formulas -------------------------------------------------------------------------------

def parse_equation(eq):
    """Linear decode of the leading bytes, or None. MIN/MAX wrappers are bounds, not part of it."""
    while m := re.fullmatch(r'(?:MIN|MAX)\((.*):-?[\d.]+\)', eq):
        eq = m[1]
    m = re.fullmatch(r'(SIGNED\d*\()?(?:INT(16|24|32)\(([A-Z:]+)\)|([A-Z]))\)?((?:[*/]\d[\d.]*)*)([+-]\d[\d.]*)?', eq)
    if not m:
        return None
    size = int(m[2]) // 8 if m[2] else 1
    if (m[3] or m[4]).split(':') != [chr(65 + i) for i in range(size)]:
        return None  # another position of a longer answer
    mul = div = 1.0
    for op, n in re.findall(r'([*/])([\d.]+)', m[5]):
        if op == '*':
            mul *= float(n)
        else:
            div *= float(n)
    decode = {'type': 'BYTES_LINEAR', 'bytes': size, 'mul': number(mul), 'div': number(div), 'offset': number(float(m[6] or 0))}
    return {**decode, 'signed': True} if m[1] else decode


def number(x):
    x = float(f'{x:.12g}')
    return int(x) if x == int(x) else x


def evaluate(decode, raw):
    if decode.get('signed') and raw >= 1 << (8 * decode['bytes'] - 1):
        raw -= 1 << (8 * decode['bytes'])
    return raw * decode['mul'] / decode['div'] + decode['offset']


def pick(variants, size, override=None):
    """(variant, why) among the merged formulas of a code; variant None = nothing fits, with the reason."""
    readable = [v for v in variants if v['decode']]
    fits = [v for v in readable if size is None or v['decode']['bytes'] == size]
    if not fits:
        if not readable:
            return None, 'La respuesta lleva varios datos juntos y la fórmula apunta a uno interior.'
        need = ' o '.join(str(n) for n in sorted({v['decode']['bytes'] for v in readable}))
        return None, f"La respuesta del coche tiene {size} byte{'s' if size != 1 else ''} y la fórmula es para {need}."
    if size is None and len(fits) < len(variants):
        return None, 'La respuesta lleva varios datos juntos y la app solo sabe leer el primero.'
    if override:
        chosen = [v for v in fits if override['formula'] in v['equations'] and override.get('unit', v['unit']) == v['unit']]
        if len(chosen) != 1:
            raise SystemExit(f'override {override} matches {len(chosen)} formulas')
        return chosen[0], override['because']
    best = min(fits, key=lambda v: (-v['cars'], not v['unit'], v['formula']))
    if len(variants) == 1:
        return best, 'only formula in the pack'
    if len(fits) == 1:
        return best, f'only one of {len(variants)} that fits the answer length'
    return best, f"used by most cars ({best['cars']} of {sum(v['cars'] for v in fits)})"


# ---- pack -----------------------------------------------------------------------------------

def varints(raw):
    value = shift = 0
    for b in raw:
        value |= (b & 127) << shift
        shift += 7
        if b < 128:
            yield value
            value = shift = 0


def read_pack(data):
    """{(unit, did): [merged formula]} used by the Volkswagen group cars of the pack."""
    size = int.from_bytes(data[6:10], 'little')
    body = data[10 + size:]
    commands, uses = [], collections.Counter()
    for line in zlib.decompress(data[10:10 + size]).decode().splitlines():
        f = line.split('\t')
        if f[0] == 'B':
            for row in zlib.decompress(body[int(f[1]):int(f[1]) + int(f[2])]).decode().splitlines():
                cells = row.split('\t')
                if cells[0] == 'C':
                    commands.append((cells[1:], []))
                else:
                    commands[-1][1].append(cells[1:])
        elif f[0] == 'R' and (f[2] in VAG or f[1].split('-')[0] in VAG) and len(f) > 8:
            stream, prev = varints(zlib.decompress(body[int(f[7]):int(f[7]) + int(f[8])])), -1
            for k in stream:
                if k & 1:  # new year masks follow
                    next(stream), next(stream)
                k >>= 1
                prev += 1 + (-((k + 1) >> 1) if k & 1 else k >> 1)
                uses[prev] += 1
    raw = collections.defaultdict(lambda: collections.defaultdict(list))
    for i, cars in uses.items():
        head, signals = commands[i]
        did = head[0].replace(' ', '')
        if not re.fullmatch('22[0-9A-F]{4}', did):
            continue
        for s in signals:
            decode, unit = parse_equation(s[2]), s[5]
            key = (decode['bytes'], f"{decode['mul'] / decode['div']:.9g}", decode['offset'], 'signed' in decode, unit) if decode else (s[2], unit)
            raw[head[1], did[2:]][key].append((cars, s[2], s[0], float(s[3]), float(s[4]), decode, unit))
    out = {}
    for code, groups in raw.items():
        out[code] = [merge(rows) for _, rows in sorted(groups.items(), key=lambda kv: str(kv[0]))]
    return out


def merge(rows):
    """One formula written in several ways: the wording and the name most cars use, the widest bounds."""
    equations, names = collections.Counter(), collections.Counter()
    for cars, eq, name, *_ in rows:
        equations[eq] += cars
        names[name] += cars
    top = min(equations, key=lambda e: (-equations[e], e))
    return {
        'cars': sum(r[0] for r in rows), 'formula': top, 'equations': sorted(equations),
        'nameEn': min(names, key=lambda n: (-names[n], n)), 'unit': rows[0][6],
        'min': number(min(r[3] for r in rows)), 'max': number(max(r[4] for r in rows)), 'decode': parse_equation(top),
    }


# ---- build ----------------------------------------------------------------------------------

def catalogued():
    known = set()
    for file in CATALOGS:
        data = json.loads((INFRA / file).read_text(encoding='utf-8'))
        known |= {(e.get('ecu', ENGINE), e['code']) for e in (data if isinstance(data, list) else data['entries']) if e['kind'] == 'DID'}
    return known


def build(pack, decisions, answered):
    """Entries of the catalog. `answered`: {(unit, did): bytes} the car answered and no catalog decodes."""
    formulas = read_pack(pack)
    missing = sorted(f'{u}:{c}' for u, c in answered if (u, c) in formulas and f'{u}:{c}' not in decisions)
    if missing:
        raise SystemExit(f'no decision for {missing}')
    entries = []
    for key in sorted(decisions, key=lambda k: (not k.startswith(ENGINE), k)):
        unit, code = key.split(':')
        d = decisions[key]
        size = answered.get((unit, code))
        if size is None and d['reason'] != 'never':
            raise SystemExit(f'{key}: not an answered code without a decode')
        variants = formulas[unit, code]
        chosen, why = pick(variants, size, d.get('choose'))
        if chosen and d['reason'] == 'auto':
            raise SystemExit(f'{key}: a formula fits, the decision needs its own reason')
        head = {'code': code, **({} if unit == ENGINE else {'ecu': unit}), 'bytes': size, 'formulas': len(variants)}
        reason = REASONS.get(d['reason'], d['reason'])
        if chosen is None or d['state'] == 'rejected':
            shown = chosen or max(variants, key=lambda v: (v['cars'], v['formula']))
            if d['state'] == 'confirmed':
                raise SystemExit(f'{key}: confirmed, but {why}')
            entries.append({**head, 'state': 'rejected', 'nameEn': shown['nameEn'], 'formula': shown['formula'],
                            'reason': why if chosen is None else reason})
            continue
        entry = {**head, 'state': d['state'], 'name': d['name'], 'nameEn': chosen['nameEn'], 'unit': d.get('unit', chosen['unit']),
                 'formula': chosen['formula'], 'decode': chosen['decode'], 'min': chosen['min'], 'max': chosen['max'],
                 'choice': why, 'reason': reason}
        if d['state'] == 'confirmed':
            entry.update(evidence=d['evidence'], sensor=d['sensor'])
        entries.append(entry)
    return {'attribution': ATTRIBUTION, 'packSha256': hashlib.sha256(pack).hexdigest(), 'entries': entries}


def render(doc):
    head = ''.join(f'  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},\n' for k, v in doc.items() if k != 'entries')
    rows = ',\n'.join('    ' + json.dumps(e, ensure_ascii=False) for e in doc['entries'])
    return f'{{\n{head}  "entries": [\n{rows}\n  ]\n}}\n'


def answered_codes():
    codes = json.loads(CODES.read_text(encoding='utf-8'))['codigos'].values()
    known = catalogued()
    return {(c['centralita'], c['codigo']): c['bytes'] for c in codes
            if c['tipo'] == 'DID' and c['responde_en_tu_coche'] and (c['centralita'], c['codigo']) not in known}


# ---- verify ---------------------------------------------------------------------------------

def judge(pairs, tolerance, drift=0):
    """None = confirmed, else why not. pairs: (gap in s, candidate, known signal)."""
    if len(pairs) < MIN_PAIRS:
        return f'only {len(pairs)} close reads'
    off = [p for p in pairs if abs(p[1] - p[2]) > tolerance + drift * p[0]]
    if off:
        return f'{len(off)} of {len(pairs)} reads out of tolerance'
    known = [p[2] for p in pairs]
    if max(known) - min(known) < MIN_SPREAD * tolerance:
        return 'the known signal barely moved'
    return None


def load_trip(path):
    trip = json.loads(Path(path).read_text(encoding='utf-8'))
    series = {}
    for signal, s in zip(trip['signals'], trip['series']):
        t, times = 0, []
        for step in s['t']:
            t += step
            times.append(t)
        series[signal['ref']] = (times, s['v'], signal)
    return series


def close_pairs(trips, ref, decode, e):
    pairs = []
    for series in trips:
        if ref not in series or e['ref'] not in series:
            continue
        times, values, known = series[e['ref']]
        for t, raw in zip(*series[ref][:2]):
            i = bisect.bisect(times, t)
            near = [j for j in (i - 1, i) if 0 <= j < len(times)]
            if not near:
                continue
            j = min(near, key=lambda j: abs(times[j] - t))
            gap = abs(times[j] - t) / 1000
            if gap <= e['maxGapS']:
                pairs.append((gap, evaluate(decode, raw), evaluate(known['decode'], values[j]) * e.get('factor', 1)))
    return pairs


def verify(doc, trips):
    bad = 0
    for e in doc['entries']:
        if e['state'] == 'rejected':
            continue
        ref = f"DID:{e['code']}" + (f"@{e['ecu']}" if 'ecu' in e else '')
        if e['state'] == 'confirmed':
            pairs = close_pairs(trips, ref, e['decode'], e['evidence'])
            verdict = judge(pairs, e['evidence']['tolerance'], e['evidence'].get('driftPerS', 0))
            if verdict is None and len(pairs) != e['evidence']['pairs']:
                verdict = f"{len(pairs)} pairs, the catalog says {e['evidence']['pairs']}"
            bad += verdict is not None
            print(f"{ref}: {'confirmed' if verdict is None else 'NOT CONFIRMED, ' + verdict} ({len(pairs)} reads against {e['evidence']['ref']})")
        values = [evaluate(e['decode'], v) for s in trips if ref in s for v in s[ref][1]]
        if any(not e['min'] <= v <= e['max'] for v in values):
            bad += 1
            print(f'{ref}: value outside its range')
        seen = 'never' if not values else 'zero' if set(values) == {0} else 'constant' if len(set(values)) == 1 else 'noref'
        if e['reason'] in (REASONS[k] for k in ('never', 'zero', 'constant', 'noref')) and e['reason'] != REASONS[seen]:
            bad += 1
            print(f'{ref}: the reason should be «{seen}»')
    return bad


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    b = sub.add_parser('build')
    b.add_argument('--pack', required=True, type=Path)
    b.add_argument('--check', action='store_true')
    v = sub.add_parser('verify')
    v.add_argument('--trip', nargs='+', required=True)
    args = parser.parse_args()
    if args.command == 'verify':
        sys.exit(1 if verify(json.loads(OUT.read_text(encoding='utf-8')), [load_trip(p) for p in args.trip]) else 0)
    doc = build(args.pack.read_bytes(), json.loads(DECISIONS.read_text(encoding='utf-8')), answered_codes())
    text = render(doc)
    if args.check:
        if OUT.read_text(encoding='utf-8') != text:
            sys.exit('vag_candidate_catalog.json is not what the generator writes')
    else:
        OUT.write_text(text, encoding='utf-8', newline='\n')
    print(dict(sorted(collections.Counter(e['state'] for e in doc['entries']).items())), 'of', len(doc['entries']))


if __name__ == '__main__':
    main()
