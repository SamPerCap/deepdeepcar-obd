#!/usr/bin/env python3
"""ECU code dictionary: every known readable code, what it is and its unit.

Merges the bundled catalogs (Spanish name, unit, formula) with the inventory of docs/COVERAGE.md
(codes the app does not decode yet: English name, no confirmed unit). Nothing is guessed: an
unconfirmed unit is null.

Usage (from the repo root):
  python scripts/ecu_dictionary.py [--trip ddc-trip-N.json ...]

--trip marks the codes that answered in an exported trip and adds the ones with no known name.
What earlier runs learnt from trips is kept. Only refs and byte counts are taken, never values.

scripts/ecu_hypotheses.json holds meanings deduced from trip data; they go to their own fields.
Candidate formulas (SPEC 0085): the confirmed ones count as catalog entries, the probable ones as
low-confidence hypotheses, the rejected ones are left out.

Writes docs/ecu_codes.json (dictionary keyed UNIT:KIND:CODE), docs/ecu_codes.csv and
dist/ecu_codes.db (SQLite, table `codes`, not versioned).
"""
import argparse
import csv
import json
import re
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INFRA = ROOT / 'packages/mobile/src/infrastructure'
CATALOGS = ['obd_standard_catalog.json', 'obdb_did_catalog.json', 'vag_did_catalog.json']
CANDIDATES = INFRA / 'vag_candidate_catalog.json'
HYPOTHESES = ROOT / 'scripts/ecu_hypotheses.json'
OUT_JSON = ROOT / 'docs/ecu_codes.json'
OUT_CSV = ROOT / 'docs/ecu_codes.csv'
OUT_DB = ROOT / 'dist/ecu_codes.db'
ENGINE = '7E0'
FIELDS = ['centralita', 'nombre_centralita', 'tipo', 'codigo', 'peticion', 'nombre', 'nombre_en', 'significado',
          'unidad', 'formula', 'bytes', 'minimo', 'maximo', 'estado', 'responde_en_tu_coche', 'fuente',
          'hipotesis', 'unidad_probable', 'formula_probable', 'confianza', 'evidencia']
STATUS = {
    'verified on car': 'verificado en tu coche',
    'in app': 'en la app',
    'unknown': 'sin comprobar',
    'rejected by car': 'tu coche no lo tiene',
    'out of scope (privacy)': 'no se lee (privacidad)',
}


def unit_names():
    text = (ROOT / 'packages/mobile/src/core/constants/ecu_names.ts').read_text(encoding='utf-8')
    names = dict(re.findall(r"request: '(\w+)', response: '\w+', name: '([^']+)'", text))
    return {**names, ENGINE: 'Motor', '7E1': 'Cambio', '74F': 'Cámara delantera', 'all units': 'Todas las centralitas'}


def num(x):
    return f'{x:g}'


def formula(decode):
    """Readable formula of a BYTES_LINEAR decode; X = the raw big-endian integer."""
    if not decode or decode.get('type') != 'BYTES_LINEAR':
        return None
    mul, div, offset = decode.get('mul', 1), decode.get('div', 1), decode.get('offset', 0)
    out = 'X' + (f' * {num(mul)}' if mul != 1 else '') + (f' / {num(div)}' if div != 1 else '')
    if offset:
        out += f" {'+' if offset > 0 else '-'} {num(abs(offset))}"
    return out + (' (con signo)' if decode.get('signed') else '')


def request_of(kind, code):
    code = code.split('#')[0]
    return {'PID': f'01 {code}', 'DID': f'22 {code[:2]} {code[2:]}', 'INFO': f'09 {code}'}[kind]


def entry(names, unit, kind, code, **values):
    base = dict.fromkeys(FIELDS)
    base.update(centralita=unit, nombre_centralita=names.get(unit, unit), tipo=kind, codigo=code,
                peticion=request_of(kind, code), responde_en_tu_coche=False)
    base.update(values)
    return base


def candidates(state):
    return [e for e in json.loads(CANDIDATES.read_text(encoding='utf-8'))['entries'] if e['state'] == state]


def build(names):
    codes = {}
    for file in CATALOGS:
        data = json.loads((INFRA / file).read_text(encoding='utf-8'))
        for e in data if isinstance(data, list) else data['entries']:
            unit = e.get('ecu', ENGINE)
            codes[f"{unit}:{e['kind']}:{e['code']}"] = entry(
                names, unit, e['kind'], e['code'], nombre=e['name'], nombre_en=e['nameEn'], significado=e['summary'],
                unidad=e['unit'] or 'sin unidad', formula=formula(e['decode']), bytes=(e['decode'] or {}).get('bytes'),
                minimo=e.get('min'), maximo=e.get('max'), estado='en la app', fuente=e['source'])
    for e in candidates('confirmed'):
        unit = e.get('ecu', ENGINE)
        codes[f"{unit}:DID:{e['code']}"] = entry(
            names, unit, 'DID', e['code'], nombre=e['name'], nombre_en=e['nameEn'], significado=e['sensor']['summary'],
            unidad=e['unit'] or 'sin unidad', formula=formula(e['decode']), bytes=e['bytes'], minimo=e['sensor']['min'],
            maximo=e['sensor']['max'], estado='en la app', fuente='obdb_vag', evidencia=e['reason'])
    text = (ROOT / 'docs/COVERAGE.md').read_text(encoding='utf-8')
    text = text.split('<!-- inventory:start -->')[1].split('<!-- inventory:end -->')[0]
    for line in text.splitlines():
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        if len(cells) < 6:
            continue
        unit, item, name, status = cells[0], cells[2], cells[3], cells[5]
        m = re.fullmatch(r'(?:(PID|DID) ([0-9A-F]+(?:#\w+)?)|09 ([0-9A-F]{2}))', item)
        if not m:
            continue
        kind, code = (m[1], m[2]) if m[1] else ('INFO', m[3])
        state = STATUS.get(status, 'previsto en la app' if status.startswith('planned') else status)
        key = f'{unit}:{kind}:{code}'
        if key not in codes:
            codes[key] = entry(names, unit, kind, code, nombre=name, nombre_en=name, fuente='docs/COVERAGE.md')
        codes[key]['estado'] = state
        codes[key]['responde_en_tu_coche'] = status == 'verified on car'
    return codes


def answered_refs(paths):
    """{key: payload bytes or None} of the signals with at least one successful read."""
    seen = {}
    for path in paths:
        trip = json.loads(Path(path).read_text(encoding='utf-8'))
        for signal, stats in zip(trip['signals'], trip['stats']):
            if stats['n'] > 0:
                kind, rest = signal['ref'].split(':', 1)
                code, _, unit = rest.partition('@')
                seen[f'{unit or ENGINE}:{kind}:{code}'] = signal.get('bytes')
    return seen


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--trip', nargs='*', default=[])
    args = parser.parse_args()
    names = unit_names()
    codes = build(names)
    seen = {}
    if OUT_JSON.exists():
        old = json.loads(OUT_JSON.read_text(encoding='utf-8'))['codigos']
        seen = {k: v['bytes'] for k, v in old.items() if v['responde_en_tu_coche']}
    seen.update(answered_refs(args.trip))
    for key, size in seen.items():
        unit, kind, code = key.split(':')
        if key not in codes:
            shared = codes.get(f'all units:{kind}:{code}', {})  # a code every VAG unit shares keeps its name
            codes[key] = entry(names, unit, kind, code, nombre=shared.get('nombre'), nombre_en=shared.get('nombre_en'),
                               fuente='viaje exportado')
        found = codes[key]
        found['responde_en_tu_coche'] = True
        found['bytes'] = found['bytes'] or size
        # Answering proves the code exists, not that a name taken from other cars is right for this one.
        if found['unidad']:
            found['estado'] = 'verificado en tu coche'
        elif found['estado'] != 'verificado en tu coche':
            found['estado'] = 'responde, nombre sin confirmar' if found['nombre'] else 'responde, significado desconocido'
    # Deduced by comparing trip values with known signals: kept in their own fields, never as confirmed data.
    for key, guess in json.loads(HYPOTHESES.read_text(encoding='utf-8')).items():
        if not codes[key]['unidad']:
            codes[key].update(guess, estado='responde, identificación probable')
    for e in candidates('probable'):
        found = codes.get(f"{e.get('ecu', ENGINE)}:DID:{e['code']}")
        if found and not found['unidad'] and not found['hipotesis']:
            found.update(hipotesis=e['name'], unidad_probable=e['unit'] or 'sin unidad', formula_probable=formula(e['decode']),
                         confianza='baja', evidencia=f"Fórmula de otros coches del grupo. {e['reason']}")
    codes = dict(sorted(codes.items(), key=lambda kv: (kv[1]['centralita'] != ENGINE, kv[1]['centralita'], kv[1]['tipo'] != 'PID', kv[1]['codigo'])))

    doc = {
        'vehiculo': 'Seat Ibiza 6F 1.0 TSI',
        'clave': 'CENTRALITA:TIPO:CODIGO. TIPO: PID (OBD-II, servicio 01), DID (UDS, servicio 22), INFO (servicio 09)',
        'nota': 'unidad null = no confirmada; hipotesis, unidad_probable y formula_probable = deducidas de viajes, sin confirmar; X en formula = entero de los bytes de la respuesta, el más alto primero',
        'atribucion': 'Parte de los datos: colaboradores de OBDb (github.com/OBDb), CC BY-SA 4.0. Ver THIRD_PARTY_NOTICES.md',
        'codigos': codes,
    }
    OUT_JSON.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    with OUT_CSV.open('w', encoding='utf-8-sig', newline='') as f:  # BOM and «;»: Excel in Spanish opens it directly
        writer = csv.DictWriter(f, ['clave', *FIELDS], delimiter=';')
        writer.writeheader()
        for key, value in codes.items():
            writer.writerow({'clave': key, **value, 'responde_en_tu_coche': 'sí' if value['responde_en_tu_coche'] else 'no'})
    OUT_DB.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(OUT_DB)
    with db:
        db.execute('DROP TABLE IF EXISTS codes')
        db.execute(f"CREATE TABLE codes (clave TEXT PRIMARY KEY, {', '.join(FIELDS)})")
        db.executemany(f"INSERT INTO codes VALUES ({', '.join('?' * (len(FIELDS) + 1))})",
                       [(k, *(v[f] for f in FIELDS)) for k, v in codes.items()])
    db.close()
    total = len(codes)
    print(f"{total} codes; {sum(1 for v in codes.values() if v['unidad'])} with unit; "
          f"{sum(1 for v in codes.values() if v['responde_en_tu_coche'])} answered on the car")


if __name__ == '__main__':
    main()
