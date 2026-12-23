#!/usr/bin/env node
/*
 * Coverage inventory checker and totals (docs/COVERAGE.md).
 *
 * Reads the inventory tables of docs/COVERAGE.md (between the `inventory:start` / `inventory:end`
 * markers) and the bundled catalogs, validates them against each other, and prints totals per
 * status, category and unit. Totals in the doc are never written by hand: `--write` regenerates
 * the block between the `totals:start` / `totals:end` markers.
 *
 * Usage (from the repo root):
 *   node scripts/coverage.js            print totals and validation problems
 *   node scripts/coverage.js --write    also rewrite the totals block in docs/COVERAGE.md
 *   node scripts/coverage.js --check    exit 1 on any problem or a stale totals block (CI-friendly)
 *   node scripts/coverage.js --ref HEAD read the catalogs as committed at a git ref instead of the
 *                                       working tree (useful while another change is in progress)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DOC = path.join(ROOT, 'docs', 'COVERAGE.md');
const CATALOG_DIR = 'packages/mobile/src/infrastructure';
const CATALOGS = ['obd_standard_catalog.json', 'obdb_did_catalog.json', 'vag_did_catalog.json'];

/** SPEC 0085: only its confirmed entries are sensors of the app. */
const CANDIDATES = 'vag_candidate_catalog.json';

const STATUSES = [
  'verified on car',
  'in app',
  'planned',
  'unknown',
  'rejected by car',
  'out of scope (write)',
  'out of scope (privacy)'
];
const COVERED = new Set(['verified on car', 'in app']);
const NOT_READABLE = new Set(['rejected by car', 'out of scope (write)', 'out of scope (privacy)']);
// A catalog entry must appear in the doc with one of these statuses.
const CATALOG_STATUSES = new Set(['verified on car', 'in app', 'rejected by car']);

function parseArgs(argv) {
  const args = { write: false, check: false, ref: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--write') args.write = true;
    else if (argv[i] === '--check') args.check = true;
    else if (argv[i] === '--ref') args.ref = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

function readCatalog(file, ref) {
  const rel = `${CATALOG_DIR}/${file}`;
  const text = ref
    ? execFileSync('git', ['show', `${ref}:${rel}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    : fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const json = JSON.parse(text);
  return Array.isArray(json) ? json : json.entries;
}

/** `planned (SPEC 0062)` → { base: 'planned', spec: '0062' }. */
function normalizeStatus(raw) {
  const m = raw.match(/^planned \(SPEC (\d{4})\)$/);
  if (m) return { base: 'planned', spec: m[1] };
  return { base: raw, spec: null };
}

function cells(line) {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());
}

function parseInventory(text) {
  const start = text.indexOf('<!-- inventory:start -->');
  const end = text.indexOf('<!-- inventory:end -->');
  if (start < 0 || end < start) throw new Error('inventory markers not found in docs/COVERAGE.md');
  const lines = text.slice(start, end).split(/\r?\n/);
  const rows = [];
  let header = null;
  lines.forEach((line, i) => {
    if (!line.trim().startsWith('|')) {
      header = null;
      return;
    }
    const c = cells(line);
    if (!header) {
      header = c.map((h) => h.toLowerCase());
      return;
    }
    if (c.every((x) => /^:?-+:?$/.test(x))) return;
    const get = (name) => c[header.indexOf(name)] ?? '';
    rows.push({
      line: i,
      unit: get('unit'),
      category: get('category'),
      item: get('item'),
      name: get('name'),
      evidence: get('evidence'),
      status: get('status'),
      notes: get('notes')
    });
  });
  return rows;
}

function specExists(num) {
  return ['backlog', 'active', 'completed'].some((dir) => {
    const d = path.join(ROOT, 'specs', dir);
    return fs.existsSync(d) && fs.readdirSync(d).some((f) => f.startsWith(`${num}_`));
  });
}

function validate(rows, catalogEntries) {
  const problems = [];
  const keys = new Map();
  for (const r of rows) {
    const { base, spec } = normalizeStatus(r.status);
    if (!STATUSES.includes(base)) problems.push(`unknown status "${r.status}" (${r.unit} ${r.item})`);
    if (base === 'planned' && !spec) problems.push(`planned without a SPEC number (${r.unit} ${r.item})`);
    if (spec && !specExists(spec)) problems.push(`SPEC ${spec} not found in specs/ (${r.unit} ${r.item})`);
    const key = `${r.unit}|${r.item}`;
    if (keys.has(key)) problems.push(`duplicate row ${r.unit} ${r.item}`);
    keys.set(key, r);
  }
  // Catalog → doc: every bundled entry is inventoried with a catalog status.
  const catalogKeys = new Set();
  for (const e of catalogEntries) {
    const key = `${e.ecu || '7E0'}|${e.kind} ${e.code}`;
    catalogKeys.add(key);
    const r = keys.get(key);
    if (!r) problems.push(`catalog entry ${e.kind}:${e.code}@${e.ecu || '7E0'} missing from the inventory`);
    else if (!CATALOG_STATUSES.has(normalizeStatus(r.status).base))
      problems.push(`catalog entry ${e.kind}:${e.code}@${e.ecu || '7E0'} is in the app but marked "${r.status}"`);
  }
  // Doc → catalog: a live-data PID/DID marked as in the app must be a catalog entry or a service read.
  for (const r of rows) {
    if (r.category !== 'live data' || !COVERED.has(r.status)) continue;
    if (!/^(PID|DID) [0-9A-F]+$/.test(r.item)) continue;
    if (!catalogKeys.has(`${r.unit}|${r.item}`) && !/service:/.test(r.notes))
      problems.push(`${r.unit} ${r.item} marked "${r.status}" but not in any catalog (add "service:" to notes if read by a service)`);
  }
  return problems;
}

function pct(n, d) {
  return d === 0 ? '0.0 %' : `${((100 * n) / d).toFixed(1)} %`;
}

function tally(rows, keyFn) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups.entries()].map(([k, rs]) => {
    const by = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const r of rs) by[normalizeStatus(r.status).base]++;
    const readable = rs.length - [...NOT_READABLE].reduce((a, s) => a + by[s], 0);
    const covered = by['verified on car'] + by['in app'];
    return { key: k, total: rs.length, by, readable, covered };
  });
}

function totalsMarkdown(rows) {
  const out = [];
  const [all] = tally(rows, () => 'all');
  out.push(`Generated by \`node scripts/coverage.js --write\` from the inventory below; do not edit by hand.`);
  out.push('');
  out.push(`- Inventoried items: **${all.total}**; readable (excluding rejected by the car and out of scope): **${all.readable}**.`);
  out.push(
    `- In the app (in app + verified on car): **${all.covered} / ${all.readable} = ${pct(all.covered, all.readable)}**; verified on our car: **${all.by['verified on car']} / ${all.readable} = ${pct(all.by['verified on car'], all.readable)}**.`
  );
  out.push(
    `- With planned SPECs: **${all.covered + all.by.planned} / ${all.readable} = ${pct(all.covered + all.by.planned, all.readable)}**; unknown (to probe): **${all.by.unknown}**.`
  );
  // Mode 01 PIDs our car advertises (evidence column starts with "advertised by our car").
  const advertised = rows.filter((r) => /^PID [0-9A-F]{2}$/.test(r.item) && r.evidence.startsWith('advertised by our car'));
  const advCovered = advertised.filter((r) => COVERED.has(r.status));
  const advSensor = advCovered.filter((r) => !/service:/.test(r.notes));
  out.push(
    `- Mode 01 PIDs advertised by our car: **${advertised.length}**; read by the app: **${advCovered.length}** (${advSensor.length} as catalog sensors, ${advCovered.length - advSensor.length} by services only).`
  );
  out.push('');
  const table = (title, groups) => {
    out.push(`| ${title} | Items | Verified | In app | Planned | Unknown | Rejected | Out of scope | Coverage |`);
    out.push('|---|---|---|---|---|---|---|---|---|');
    for (const g of groups)
      out.push(
        `| ${g.key} | ${g.total} | ${g.by['verified on car']} | ${g.by['in app']} | ${g.by.planned} | ${g.by.unknown} | ${g.by['rejected by car']} | ${g.by['out of scope (write)'] + g.by['out of scope (privacy)']} | ${pct(g.covered, g.readable)} |`
      );
    out.push('');
  };
  table('Category', tally(rows, (r) => r.category));
  table('Unit', tally(rows, (r) => r.unit));
  const planned = tally(
    rows.filter((r) => normalizeStatus(r.status).spec),
    (r) => `SPEC ${normalizeStatus(r.status).spec}`
  ).sort((a, b) => a.key.localeCompare(b.key));
  out.push('Planned items per SPEC: ' + planned.map((g) => `${g.key} ${g.total}`).join(' · ') + '.');
  out.push('');
  out.push('Coverage = (verified + in app) / (items − rejected − out of scope).');
  return out.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const text = fs.readFileSync(DOC, 'utf8');
  const rows = parseInventory(text);
  const catalogEntries = [
    ...CATALOGS.flatMap((f) => readCatalog(f, args.ref)),
    ...readCatalog(CANDIDATES, args.ref)
      .filter((e) => e.state === 'confirmed')
      .map((e) => ({ ...e, kind: 'DID' }))
  ];
  const problems = validate(rows, catalogEntries);
  const totals = totalsMarkdown(rows);

  const start = '<!-- totals:start -->';
  const end = '<!-- totals:end -->';
  const s = text.indexOf(start);
  const e = text.indexOf(end);
  if (s < 0 || e < s) problems.push('totals markers not found in docs/COVERAGE.md');
  const current = s >= 0 && e > s ? text.slice(s + start.length, e).trim() : '';
  const stale = current.replace(/\r\n/g, '\n') !== totals;

  console.log(totals);
  console.log('');
  console.log(`Catalog entries read: ${catalogEntries.length}${args.ref ? ` (git ${args.ref})` : ' (working tree)'}`);
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):`);
    for (const p of problems) console.log(`- ${p}`);
  } else console.log('Inventory and catalogs agree.');

  if (args.write && s >= 0 && e > s) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const next = text.slice(0, s + start.length) + eol + totals.replace(/\n/g, eol) + eol + text.slice(e);
    fs.writeFileSync(DOC, next);
    console.log('Totals block written.');
  } else if (stale) console.log('Totals block in docs/COVERAGE.md is stale: run with --write.');

  if (args.check && (problems.length || (stale && !args.write))) process.exit(1);
}

main();
