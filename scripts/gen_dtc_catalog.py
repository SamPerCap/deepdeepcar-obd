#!/usr/bin/env python3
"""Builds the imported fault-code catalogs (SPEC 0086) from a Caruspex checkout.

    python scripts/gen_dtc_catalog.py --source <path to Caruspex> [--dump <file>]

Caruspex (https://github.com/SenseiIssei/Caruspex) is MIT licensed. Its files are read as data:
nothing of it is imported or executed. Inputs are the generated fault-code tables, the phrase table
and the Spanish translations. Output is deterministic (no dates, stable order):

    packages/mobile/src/infrastructure/dtc_catalog_generic.json   SAE J2012 P, C, B and U codes
    packages/mobile/src/infrastructure/dtc_catalog_vag.json       VAG manufacturer codes

Format: `phrases` holds each Spanish phrase once; `records` is one string with a line per code,
`CODE|severity|single|part|args|fault|lead` (indices into `phrases`), so loading a file builds no
object per code. The text is composed at lookup time by `dtc_catalog_loader.ts`.

Spanish: their translations, then `scripts/dtc_es_overrides.json` (by English text) and the
wording rules below (the wording of DeepDeepCar's own entries). A missing translation, or a
placeholder that cannot be filled, stops the run.
"""

from __future__ import annotations

import argparse
import glob
import io
import json
import os
import re
import subprocess
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "packages", "mobile", "src", "infrastructure")
OVERRIDES = os.path.join(REPO, "scripts", "dtc_es_overrides.json")

STR = r'"((?:[^"\\]|\\.)*)"'
PHRASE = re.compile(r"Text::new\(" + STR + ", " + STR + r"\)")
PLAIN = re.compile(r"\b([ru])\(" + STR + ", " + STR + ", " + STR + r", Severity::(\w+), DtcSystem::\w+")
COMPOSED = re.compile(
    r"\bq\(" + STR + r", (\d+), " + STR + r", (\d+|NO_PHRASE), (true|false), (true|false), Severity::(\w+), DtcSystem::\w+"
)

# Their scale: Critical = stop driving, High = next days, Medium = soon, Low/Info = some time.
# Ours (lib/dtc_advice.ts): high = stop driving, medium = this week, low = next service.
SEVERITY = {"Critical": "h", "High": "m", "Medium": "m", "Low": "l", "Info": "l"}

LICENSE_NOTICE = (
    "Fault-code data derived from Caruspex (https://github.com/SenseiIssei/Caruspex), MIT License, "
    "Copyright (c) 2026 SenseiIssei. Permission is hereby granted, free of charge, to any person obtaining "
    "a copy of this software and associated documentation files (the \"Software\"), to deal in the Software "
    "without restriction, including without limitation the rights to use, copy, modify, merge, publish, "
    "distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software "
    "is furnished to do so, subject to the following conditions: The above copyright notice and this "
    "permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE "
    "IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO "
    "THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT "
    "SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN "
    "AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR "
    "THE USE OR OTHER DEALINGS IN THE SOFTWARE."
)
SOURCES = {
    "generic": "Facts: SAE J2012 code numbers; obdex (CC0-1.0); GM public OBD documents and manufacturer bulletins at NHTSA. Spanish adapted from the Caruspex translations.",
    "vag": "Facts: manufacturer bulletins published by NHTSA (US government data). Spanish adapted from the Caruspex translations.",
}


def read(path: str) -> str:
    with io.open(path, encoding="utf-8") as f:
        return f.read()


def unescape(text: str) -> str:
    return json.loads('"' + text + '"')


def translations(source: str) -> dict[str, str]:
    """English text -> Spanish, first file in name order wins."""
    out: dict[str, str] = {}
    for path in sorted(glob.glob(os.path.join(source, "translations", "source", "core_*.json"))):
        es_path = os.path.join(source, "translations", "es", os.path.basename(path))
        if not os.path.exists(es_path):
            continue
        es = json.loads(read(es_path))
        for row in json.loads(read(path)):
            text = es.get(row["id"])
            if text:
                out.setdefault(row["en"], text)
    return out


def block(text: str, name: str) -> list[str]:
    match = re.search(r"static " + name + r": &\[Record\] = &\[\n(.*?)\n\];", text, re.S)
    if not match:
        sys.exit(f"table {name} not found")
    return match.group(1).split("\n")


def records(lines: list[str], phrases: list[str]) -> tuple[list[tuple], int]:
    """(code, severity, single, part_en, args, fault_en, lead) per line; unsourced codes are dropped."""
    out, unsourced = [], 0
    for line in lines:
        plain = PLAIN.search(line)
        if plain:
            if plain[1] == "u":  # no source found for the meaning: left out
                unsourced += 1
                continue
            out.append((unescape(plain[2]), SEVERITY[plain[5]], False, unescape(plain[4]), "", None, False))
            continue
        q = COMPOSED.search(line)
        if not q:
            sys.exit(f"unparsed record: {line}")
        fault = None if q[4] == "NO_PHRASE" else phrases[int(q[4])]
        out.append((unescape(q[1]), SEVERITY[q[7]], q[6] == "true", phrases[int(q[2])], unescape(q[3]), fault, q[5] == "true"))
    return out, unsourced


# --- Spanish wording -----------------------------------------------------------------------------

END_RULES = [  # written-out texts: (English ending, Spanish ending, replacement)
    (" control circuit/open", r" ?[-:]? ?circuito de control ?/ ?abierto$", ": circuito de control abierto o averiado"),
    (" control circuit low", r" ?[-:]? ?circuito de control bajo$", ": señal baja en el circuito de control"),
    (" control circuit high", r" ?[-:]? ?circuito de control alto$", ": señal alta en el circuito de control"),
    (" circuit/open", r" ?[-:]? ?circuito ?/ ?abierto$", ": circuito abierto o averiado"),
    (" circuit low", r" ?[-:]? ?circuito bajo$", ": señal baja en el circuito"),
    (" circuit high", r" ?[-:]? ?circuito alto$", ": señal alta en el circuito"),
    (" circuit low", r" bajo$", ": señal baja"),
    (" circuit high", r" alto$", ": señal alta"),
    (" low", r" bajo$", ": señal baja"),
    (" high", r" alto$", ": señal alta"),
]

GLOSSARY = [
    (r"\b([Dd])el módulo de control\b", r"\1e la centralita"),
    (r"\bal módulo de control\b", "a la centralita"),
    (r"\bAl módulo de control\b", "A la centralita"),
    (r"\bel módulo de control\b", "la centralita"),
    (r"\bEl módulo de control\b", "La centralita"),
    (r"\bun módulo de control\b", "una centralita"),
    (r"\blos módulos de control\b", "las centralitas"),
    (r"\bmódulos de control\b", "centralitas"),
    (r"\bMódulos de control\b", "Centralitas"),
    (r"\bmódulo de control\b", "centralita"),
    (r"\bMódulo de control\b", "Centralita"),
    (r"\bcentralita de la transmisión\b", "centralita del cambio"),
    (r"\bCentralita de la transmisión\b", "Centralita del cambio"),
    (r"\bdel sensor de O2\b", "de la sonda lambda"),
    (r"\bal sensor de O2\b", "a la sonda lambda"),
    (r"\bel sensor de O2\b", "la sonda lambda"),
    (r"\bEl sensor de O2\b", "La sonda lambda"),
    (r"\bde los sensores de O2\b", "de las sondas lambda"),
    (r"\blos sensores de O2\b", "las sondas lambda"),
    (r"\bsensores de O2\b", "sondas lambda"),
    (r"\bSensores de O2\b", "Sondas lambda"),
    (r"\bsensor de O2\b", "sonda lambda"),
    (r"\bSensor de O2\b", "Sonda lambda"),
]


# Literal translation habits of the source, fixed after reading every distinct phrase (SPEC 0086).
WORDING = [
    (r": entrada duplicada de [PCBU][0-9A-F]{4}$", ""),
    (r"^Posición del cigüeñal: posición del árbol de levas, correlación,?", "Correlación cigüeñal/árbol de levas,"),
    (r"^(Correlación[^:(]*): ", r"\1 y "),
    (r"banco (\d) sensor (\d) - (.*)$", r"banco \1 sensor \2: \3"),
    (r":? banco (\d) sensor (\d)(?=$|:)", r" (banco \1, sensor \2)"),
    (r": circuito ?/ ?abierto$", ": circuito abierto o averiado"),
    (r"entrada baja del circuito$", "señal baja en el circuito"),
    (r", rendimiento/bajo$", ": funcionamiento incorrecto o señal baja"),
    (r"\brendimiento/atascado (desactivado|desacoplado)\b", r"funcionamiento incorrecto o bloqueo en \1"),
    (r"\brendimiento/atascado\b", "funcionamiento incorrecto o agarrotamiento"),
    (r"\brendimiento/demasiado lento\b", "funcionamiento incorrecto, demasiado lento"),
    (r"\batascado activado\b", "bloqueado en activado"),
    (r"\bcircuito funcionamiento\b", "circuito con funcionamiento"),
    (r": circuito, rango/rendimiento", ": circuito fuera de rango o con funcionamiento incorrecto"),
    (r"\brango/rendimiento\b", "fuera de rango o funcionamiento incorrecto"),
    (r"([:,]) rendimiento\b", r"\1 funcionamiento incorrecto"),
    (r"^Rendimiento (de|del) ", r"Funcionamiento incorrecto \1 "),
    (r": circuito intermitente$", ": señal intermitente en el circuito"),
    (r": circuito$", ": fallo en el circuito"),
    (r": circuito (alto)$", ": señal alta en el circuito"),
    (r": circuito (bajo)$", ": señal baja en el circuito"),
    (r": eléctrico$", ": fallo eléctrico"),
    (r": intermitente$", ": fallo intermitente"),
    (r": (bajo|baja)$", ": señal baja"),
    (r": (alto|alta)$", ": señal alta"),
    (r": abierto$", ": circuito abierto"),
    (r" (bajo) \(leva", ": señal baja (leva"),
    (r" (alto) \(leva", ": señal alta (leva"),
    (r"\batascado/abierto\b", "atascado abierto"),
    (r"^(Circuito.*)/abierto\b", r"\1 abierto o averiado"),
    (r"(Señal de retorno.*)/abierto\b", r"\1: circuito abierto"),
    (r"\bbajo/rendimiento\b", "bajo o funcionamiento incorrecto"),
    (r"\bo rendimiento del sistema\b", "o funcionamiento incorrecto del sistema"),
    (r"^Rendimiento interno (de|del) ", r"Funcionamiento incorrecto interno \1 "),
    (r"\bdel HO2S\b", "de la sonda lambda"),
    # «centralita» is feminine where «módulo» was not.
    (r"\b([Cc]entralita) telemático\b", r"\1 telemática"),
    (r"\b([Cc]entralita) háptico\b", r"\1 háptica"),
    (r"\b([Cc]entralita) activo\b", r"\1 activa"),
    (r"\b([Cc]entralita) interno\b", r"\1 interna"),
    (r"\b([Cc]entralita del cambio) bloqueado\b", r"\1 bloqueada"),
    (r"\b([Cc]entralita (?:de entretenimiento|de iluminación|de climatización|de los sistemas de retención laterales|de la dirección asistida))[:,]? (delanter|traser|izquierd|derech)o\b", r"\1 \2a"),
    (r"(, fuera de rango o funcionamiento incorrecto): trasero$", r"\1 (trasera)"),
]


def bank_style(text: str) -> str:
    """«… - banco 1 sensor 2» and «… banco 1» become «… (banco 1, sensor 2)», as in our entries."""
    text = re.sub(r"(?<![/(])(?<!/ )\s*[-,:]?\s*\bbanco (\d|%\d) sensor (\d|%\d|[AB]\b)$", r" (banco \1, sensor \2)", text)
    return re.sub(r"(?<![/(])(?<!/ )\s*[-,:]?\s*\bbanco (\d|%\d)$", r" (banco \1)", text)


def tidy(es: str) -> str:
    for pattern, replacement in GLOSSARY:
        es = re.sub(pattern, replacement, es)
    es = es.replace(" - ", ": ", 1)
    return re.sub(r"\s+", " ", es).strip().rstrip(".")


class Spanish:
    def __init__(self, translated: dict[str, str], overrides: dict) -> None:
        self.translated = translated
        self.faults = overrides["faults"]
        self.texts = overrides["texts"]
        self.used: set[str] = set()

    def lookup(self, en: str) -> str:
        if en in self.texts:
            self.used.add(en)
            return self.texts[en]
        if en not in self.translated:
            sys.exit(f"no Spanish text for: {en}")
        return self.translated[en]

    def fault(self, en: str) -> str:
        if en in self.faults:
            return self.faults[en]
        return tidy(self.lookup(en))

    def part(self, en: str, plain: bool) -> str:
        es = self.lookup(en).strip().rstrip(".")
        if en in self.texts:
            return es
        # A trailing bank/sensor is set aside so the ending rules see the fault words.
        suffix = ""
        match = re.search(r"\s*[-,]?\s*\bbanco (\d|%\d)( sensor (\d|%\d))?$", es)
        if match and not es[: match.start()].endswith("/"):
            es, suffix = es[: match.start()], match[0]
        if "circuit/open" in en or "circuit /open" in en:
            es = re.sub(r" ?/ ?abierto\b", " abierto o averiado", es)
        if plain:
            core = re.split(r" - (?:bank|cylinder)", en)[0]
            for ending, pattern, replacement in END_RULES:
                if len(ending.split()) == 1 and "circuit" not in core:
                    continue
                if core.endswith(ending) and re.search(pattern, es):
                    es = re.sub(pattern, replacement, es)
                    break
        es = tidy(es + suffix)
        es = bank_style(es)
        for pattern, replacement in WORDING:
            es = re.sub(pattern, replacement, es)
        return es


def build(rows: list[tuple], spanish: Spanish, source: str) -> tuple[dict, list[tuple[str, str, str]]]:
    phrases: list[str] = []
    index: dict[str, int] = {}
    seen: list[tuple[str, str, str]] = []  # (kind, en, es) for review

    def intern(kind: str, en: str, es: str) -> int:
        if es not in index:
            index[es] = len(phrases)
            phrases.append(es)
            seen.append((kind, en, es))
        return index[es]

    lines = []
    for code, severity, single, part_en, args, fault_en, lead in sorted(rows):
        part = spanish.part(part_en, plain=fault_en is None and not args)
        parts_args = args.split("|") if args else []
        wanted = {int(n) for n in re.findall(r"%(\d)", part)}
        if wanted - set(range(1, len(parts_args) + 1)):
            sys.exit(f"{code}: unfilled placeholder in {part!r} with args {args!r}")
        dropped = set(range(1, len(parts_args) + 1)) - wanted
        if dropped:
            sys.exit(f"{code}: argument(s) {sorted(dropped)} of {args!r} lost in {part!r} (from {part_en!r})")
        what = intern("part", part_en, part)
        how = "" if fault_en is None else str(intern("fault", fault_en, spanish.fault(fault_en)))
        lines.append(f"{code}|{severity}|{'1' if single else ''}|{what}|{','.join(parts_args)}|{how}|{'1' if lead else ''}")
    data = {
        "version": 1,
        "license": LICENSE_NOTICE,
        "source": SOURCES[source],
        "phrases": phrases,
        "records": "\n" + "\n".join(lines) + "\n",
    }
    return data, seen


def write(name: str, data: dict) -> None:
    path = os.path.join(OUT, name)
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{name}: {os.path.getsize(path)} bytes")


def report(name: str, rows: list[tuple]) -> None:
    by_letter = {letter: sum(1 for r in rows if r[0][0] == letter) for letter in "PCBU"}
    single = sum(1 for r in rows if r[2])
    severity = {s: sum(1 for r in rows if r[1] == s) for s in "hml"}
    print(f"{name}: {len(rows)} codes {by_letter}, {len(rows) - single} without note, {single} single source, severity {severity}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--source", required=True, help="path of a Caruspex checkout")
    parser.add_argument("--dump", help="also write every distinct phrase (kind, English, Spanish) for review")
    args = parser.parse_args()

    generated = os.path.join(args.source, "crates", "caruspex-data", "src", "generated")
    phrases = [unescape(en) for _, en in PHRASE.findall(read(os.path.join(generated, "dtc_phrases.rs")))]
    powertrain = read(os.path.join(generated, "dtc_generic_p.rs"))
    others = read(os.path.join(generated, "dtc_generic_cbu.rs"))
    brands = read(os.path.join(generated, "dtc_brands.rs"))

    generic, unsourced_generic = records(
        block(powertrain, "POWERTRAIN") + block(others, "CHASSIS") + block(others, "BODY") + block(others, "NETWORK"),
        phrases,
    )
    vag, unsourced_vag = records(block(brands, "FAMILY_VAG"), phrases)
    for name, rows in (("generic", generic), ("vag", vag)):
        codes = [r[0] for r in rows]
        if len(set(codes)) != len(codes) or not all(re.fullmatch(r"[PCBU][0-3][0-9A-F]{3}", c) for c in codes):
            sys.exit(f"{name}: duplicate or malformed code")

    with io.open(OVERRIDES, encoding="utf-8") as f:
        overrides = json.load(f)
    spanish = Spanish(translations(args.source), overrides)

    dump = []
    for name, rows in (("generic", generic), ("vag", vag)):
        data, seen = build(rows, spanish, name)
        write(f"dtc_catalog_{name}.json", data)
        report(name, rows)
        print(f"{name}: {len(data['phrases'])} distinct phrases")
        dump += [(name, *s) for s in seen]
    print(f"left out, no source for the meaning: generic {unsourced_generic}, VAG {unsourced_vag}")
    print(f"codes in both tables: {len({r[0] for r in generic} & {r[0] for r in vag})}")
    unused = sorted(set(overrides["texts"]) - spanish.used)
    if unused:
        print(f"unused overrides: {unused}")
    try:
        commit = subprocess.run(
            ["git", "-C", args.source, "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
        print(f"source commit: {commit}")
    except (OSError, subprocess.CalledProcessError):
        print("source commit: unknown")

    if args.dump:
        with io.open(args.dump, "w", encoding="utf-8", newline="\n") as f:
            for row in dump:
                f.write("\t".join(row) + "\n")


if __name__ == "__main__":
    main()
