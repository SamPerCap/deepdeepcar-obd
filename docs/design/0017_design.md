# SPEC 0017 — Diagnostic Code Discovery (deterministic core) — Architect Design

**Single source of truth for Tests ∥ Dev.** Every signature, error name, field, and
order-of-operations below is exact. Tests write against this contract; Dev implements
exactly this shape. Neither talks to the other. `verde-a-la-primera` depends on matching
this document byte-for-byte.

Conventions inherited (verified on disk): snake_case files, PascalCase classes, VOs =
private constructor + static factory + getters + immutable, exceptions extend a domain
base with `.name` + `Object.setPrototypeOf`, functions ≤20 lines, `@/` alias →
`packages/backend/src/`, DI symbols in `@/di_types`, decorated classes import `TYPES`
from `@/di_types`.

---

## 0. Exact contracts (copy-pasteable)

These declarations are normative. Tests and Dev both key on them.

```ts
// ── core/value_objects/discovered_code.ts ──────────────────────────────
export type CodeKind = 'PID' | 'DID';
export type CodeStatus =
  | 'SUPPORTED'
  | 'NOT_SUPPORTED'
  | 'LOCKED'
  | 'NEGATIVE'
  | 'INCONCLUSIVE';

export interface DiscoveredCodeProps {
  kind: CodeKind;
  id: string;               // hex, uppercase, no 0x. e.g. '0C' (PID), '0093' (DID)
  ecuAddress: string;       // e.g. '7E0'
  status: CodeStatus;
  payloadLength?: number;   // ONLY when status === 'SUPPORTED'
  sampleBytes?: number[];   // ONLY when status === 'SUPPORTED'
  nrc?: number;             // ONLY when status === 'NEGATIVE' | 'LOCKED'
}

export class DiscoveredCode {
  private constructor(private readonly props: Readonly<DiscoveredCodeProps>);
  static create(props: DiscoveredCodeProps): DiscoveredCode;

  get kind(): CodeKind;
  get id(): string;
  get ecuAddress(): string;
  get status(): CodeStatus;
  get payloadLength(): number | undefined;
  get sampleBytes(): number[] | undefined;   // defensive copy on read
  get nrc(): number | undefined;

  /** identity for merge: same kind + same id + same ecuAddress */
  identityKey(): string;                       // `${kind}:${ecuAddress}:${id}`
  equals(other: DiscoveredCode): boolean;      // identityKey + status + payload/nrc equal
  toJSON(): DiscoveredCodeProps;
  static fromJSON(raw: DiscoveredCodeProps): DiscoveredCode;
}

// ── core/value_objects/discovery_report.ts ─────────────────────────────
export interface DiscoveryStats {
  scanned: number;
  supported: number;
  locked: number;
  inconclusive: number;
}

export interface DiscoveryReportProps {
  vehicleId: string;
  ecuAddress: string;
  codes: DiscoveredCodeProps[];   // serialized form of each code
  stats: DiscoveryStats;
}

export class DiscoveryReport {
  private constructor(
    private readonly _vehicleId: string,
    private readonly _ecuAddress: string,
    private readonly _codes: readonly DiscoveredCode[],
    private readonly _stats: Readonly<DiscoveryStats>
  );

  /** stats are DERIVED from codes; caller passes only codes. */
  static create(vehicleId: string, ecuAddress: string, codes: DiscoveredCode[]): DiscoveryReport;

  get vehicleId(): string;
  get ecuAddress(): string;
  get codes(): readonly DiscoveredCode[];   // defensive copy
  get stats(): DiscoveryStats;

  toJSON(): DiscoveryReportProps;
  static fromJSON(raw: DiscoveryReportProps): DiscoveryReport;
}

// ── core/interfaces/obd_pid_scanner.ts ─────────────────────────────────
export interface IObdPidScanner {
  scanSupportedPids(signal?: AbortSignal): Promise<number[]>;
}

// ── core/interfaces/uds_did_scanner.ts ─────────────────────────────────
export interface DidScanProgress {
  scanned: number;
  total: number;
  found: number;
}

export interface DidScanOptions {
  delayMs: number;
  ecuAddress?: string;                         // default '7E0'
  signal?: AbortSignal;
  onProgress?: (p: DidScanProgress) => void;
}

export interface IUdsDidScanner {
  scanRange(start: number, end: number, opts: DidScanOptions): Promise<DiscoveredCode[]>;
}

// ── core/interfaces/code_catalog_repository.ts ─────────────────────────
export interface ICodeCatalogRepository {
  save(report: DiscoveryReport): Promise<void>;
  load(vehicleId: string, ecuAddress: string): Promise<DiscoveryReport | null>;
}

// ── config.ts (DiscoveryOptions defaults) ──────────────────────────────
export interface DiscoveryOptions {
  didRange: { start: number; end: number };
  delayMs: number;
  includePidScan: boolean;
  signal?: AbortSignal;
}
export const DEFAULT_DISCOVERY_OPTIONS: DiscoveryOptions = {
  didRange: { start: 0x0000, end: 0x00ff },
  delayMs: 30,
  includePidScan: true
};

// ── application/services/code_discovery_service.ts (discover input) ─────
export interface DiscoverInput {
  vehicleId: string;
  ecuAddress?: string;                         // default '7E0'
  options?: Partial<DiscoveryOptions>;
  onProgress?: (p: DidScanProgress) => void;
}

// ── constructor signatures (exact) ─────────────────────────────────────
class ObdPidScanner implements IObdPidScanner {
  constructor(connector: IDeviceConnector);    // @inject(TYPES.DeviceConnector)
}
class UdsDidScanner implements IUdsDidScanner {
  constructor(protocol: IProtocolHandler);     // @inject(TYPES.ProtocolHandler)
}
class FileCodeCatalogRepository implements ICodeCatalogRepository {
  constructor(baseDir: string);                // @unmanaged(); default DEFAULT_CATALOG_DIR
}
class CodeDiscoveryService {
  constructor(
    pidScanner: IObdPidScanner,                // @inject(TYPES.ObdPidScanner)
    didScanner: IUdsDidScanner,                // @inject(TYPES.UdsDidScanner)
    repository: ICodeCatalogRepository         // @inject(TYPES.CodeCatalogRepository)
  );
}
```

---

## 1. `DiscoveredCode` VO — `core/value_objects/discovered_code.ts` (Dev-owned)

**Fields:** see `DiscoveredCodeProps` above. Immutability: single `private readonly props`
frozen via `Object.freeze` on the internal object; `sampleBytes` returned as a fresh copy
(`[...this.props.sampleBytes]`) so callers can't mutate the array.

**Factory `create(props)` validation (in this exact order — validation order matters for
which error Tests expect first):**

1. `kind` must be `'PID'` or `'DID'` → else `InvalidDiscoveredCodeError('kind', kind)`.
2. `id` must be a non-empty string matching `/^[0-9A-F]+$/` **after** `id.toUpperCase()`.
   The stored `id` is the **uppercased** value. On failure →
   `InvalidDiscoveredCodeError('id', id)`.
3. `ecuAddress` must be a non-empty string → else `InvalidDiscoveredCodeError('ecuAddress', ecuAddress)`.
4. `status` must be one of the 5 union members → else `InvalidDiscoveredCodeError('status', status)`.
5. Coherence — `payloadLength` / `sampleBytes` present **iff** `status === 'SUPPORTED'`:
   - if `status === 'SUPPORTED'`: both `payloadLength` and `sampleBytes` **must** be defined,
     `payloadLength` a non-negative integer, `sampleBytes` an array of length `payloadLength`.
     `nrc` must be `undefined`.
   - if `status !== 'SUPPORTED'`: `payloadLength` and `sampleBytes` must be `undefined`.
6. Coherence — `nrc` present **iff** `status === 'NEGATIVE' || status === 'LOCKED'`:
   - those two statuses require `nrc` a number (integer 0–255);
   - all other statuses require `nrc === undefined`.
   - Violations → `InvalidDiscoveredCodeError('coherence', <describe>)`.

**Exception:** reuse the existing `parse_error.ts` family style but a **new** small error is
justified here (there is no existing "invalid discovered code" error). Add
`InvalidDiscoveredCodeError` to `core/exceptions/parse_error.ts` (extends `ParseError`) —
this is a **format/validation** error, sibling to `InvalidDiagnosticIdentifierError`, so it
belongs in the same module, NOT a new file. Signature:
`new InvalidDiscoveredCodeError(field: string, value: unknown)` →
message `Invalid DiscoveredCode.${field}: ${String(value)}`. (This is a validation error,
not the catalog-persistence error of §8.)

**`identityKey()`** = `` `${kind}:${ecuAddress}:${id}` ``. Two codes are the *same code*
when identity keys match; the merge (§7) picks the winner by status priority.

**`equals(other)`** = same `identityKey()` AND same `status` AND same `payloadLength` AND
same `nrc` AND same `sampleBytes` (element-wise). Used by tests for round-trip equivalence.

**`toJSON()`** returns a plain `DiscoveredCodeProps` object with only the defined fields
present (omit `payloadLength`/`sampleBytes`/`nrc` when undefined — do NOT emit `undefined`
keys, so the JSON round-trip is exact). **`fromJSON(raw)`** = `create(raw)` (re-validates).

---

## 2. `DiscoveryReport` VO — `core/value_objects/discovery_report.ts` (Dev-owned)

**Fields:** `vehicleId`, `ecuAddress`, `codes: readonly DiscoveredCode[]`, `stats`.

**`create(vehicleId, ecuAddress, codes)`** — stats are DERIVED, not passed:
- `scanned` = `codes.length`
- `supported` = count of `status === 'SUPPORTED'`
- `locked` = count of `status === 'LOCKED'`
- `inconclusive` = count of `status === 'INCONCLUSIVE'`

Validation: `vehicleId` and `ecuAddress` non-empty strings (else
`InvalidDiscoveredCodeError('vehicleId'|'ecuAddress', …)`). `codes` copied defensively.

**Exact JSON shape (persistence round-trip contract — CA9). This is what `save` writes and
`load`/`fromJSON` reads, byte-for-byte:**

```json
{
  "vehicleId": "ibiza-6f",
  "ecuAddress": "7E0",
  "codes": [
    { "kind": "DID", "id": "0093", "ecuAddress": "7E0", "status": "SUPPORTED", "payloadLength": 1, "sampleBytes": [24] },
    { "kind": "DID", "id": "0091", "ecuAddress": "7E0", "status": "NOT_SUPPORTED" },
    { "kind": "DID", "id": "0092", "ecuAddress": "7E0", "status": "LOCKED", "nrc": 51 }
  ],
  "stats": { "scanned": 3, "supported": 1, "locked": 1, "inconclusive": 0 }
}
```

Key ordering in `toJSON` for each code: `kind, id, ecuAddress, status, [payloadLength], [sampleBytes], [nrc]`
(optional keys only when defined). Report key order: `vehicleId, ecuAddress, codes, stats`.
`fromJSON` reconstructs each code via `DiscoveredCode.fromJSON` then calls
`DiscoveryReport.create(vehicleId, ecuAddress, codes)` — stats are **recomputed**, so a
tampered `stats` in the file is self-healing and `save→load` yields an `equals`-equivalent
report. (`sampleBytes` numbers, e.g. `24` = `0x18`.)

---

## 3. Interfaces (Core) — signatures

Exactly as in §0. Files (all Dev-owned):
- `core/interfaces/obd_pid_scanner.ts` → `IObdPidScanner`
- `core/interfaces/uds_did_scanner.ts` → `IUdsDidScanner`, `DidScanOptions`, `DidScanProgress`
- `core/interfaces/code_catalog_repository.ts` → `ICodeCatalogRepository`

ISP: three minimal, separate interfaces (no god-interface). DIP: `CodeDiscoveryService`
depends only on these, never on concretes.

---

## 4. RESOLVED — the DID-encoding design tension

**Decision (ONE approach): the scanner formats a numeric DID as an `IDE`-prefixed,
4-hex-uppercase string and calls the UNMODIFIED `IProtocolHandler.readDataByIdentifier(string)`.**

- Core `IProtocolHandler` is **NOT** modified. No new raw-read capability is added.
- Exact transform the scanner applies for numeric DID `n`:
  ```ts
  const hex4 = n.toString(16).toUpperCase().padStart(4, '0'); // 0x93  -> '0093'
  const didString = `IDE${hex4}`;                              //       -> 'IDE0093'
  await protocol.readDataByIdentifier(didString);
  ```
  `didString` matches `/^IDE[0-9A-F]+$/` so `DiagnosticIdentifier.create` (called inside the
  real handler) passes. **The mock in Tests keys on exactly `'IDE0093'` etc.**
- The resulting `DiscoveredCode.id` is the **4-hex form without prefix**: `hex4` = `'0093'`
  (matches CA2 `id:'0093'`). So `id` is derived by `hex4`, not by stripping the string.
- **Real-hardware gap (documented, deferred to RF-HW):** on real hardware the injected
  `MapDidCodec` has only 2 entries, so `readDataByIdentifier('IDE0091')` for an unmapped DID
  throws `UnknownDidError` before hitting the bus. Range-scanning arbitrary numeric DIDs on
  real hardware therefore needs a raw-encoding path (a numeric-passthrough codec or a
  `readRawDataByIdentifier(number)`), which is **out of scope** here (aligns with RF-HW2/3).
  In the deterministic core the handler is mocked, so this does not block; a comment in
  `uds_did_scanner.ts` records the gap. If `UnknownDidError` is thrown at runtime it is NOT
  swallowed silently as a scan result — see classification below (it propagates; the mock in
  tests never throws it because it is keyed on the exact string).

**Classification — how the scanner maps the handler outcome to `DiscoveredCode.status`.**
The scanner wraps the single `await protocol.readDataByIdentifier(didString)` in try/catch:

| Handler outcome | `status` | Extra fields |
|---|---|---|
| resolves with `Buffer` (positive; echo already stripped by handler) | `SUPPORTED` | `payloadLength = buf.length`, `sampleBytes = [...buf]` |
| throws `UDSNegativeResponseError` with `.errorCode === 0x31` | `NOT_SUPPORTED` | — (no nrc — BR3 canonical "absent") |
| throws `UDSNegativeResponseError` with `.errorCode === 0x33` | `LOCKED` | `nrc = 0x33` |
| throws `UDSNegativeResponseError`, any other `.errorCode` | `NEGATIVE` | `nrc = errorCode` |
| throws `TimeoutError` | `INCONCLUSIVE` | — (continue, do NOT abort — BR5/CA5) |

CA2 verification: positive `62 00 93 18` → handler resolves with `subarray(3)` = `[0x18]` →
`payloadLength:1`, `sampleBytes:[0x18]`, `id:'0093'`, `status:'SUPPORTED'`. ✔
CA3: `7F 22 31` → `UDSNegativeResponseError.errorCode===0x31` → `NOT_SUPPORTED`. ✔
CA4: `7F 22 33` → `errorCode===0x33` → `LOCKED, nrc:0x33`. ✔ CA5: timeout → `INCONCLUSIVE`,
loop continues. ✔ Any **other** thrown error (e.g. `UnknownDidError`, `SessionNotOpenError`,
`UnexpectedResponseError`) is NOT caught here and **propagates** — those are programmer/setup
errors, not scan classifications. (Tests never trigger them because the mock is keyed on the
exact `IDE` string and resolves/rejects with the four documented outcomes only.)

Constant used for NRC branch: import `UDS_NRC` if present; otherwise inline `0x31`/`0x33`
locally as named consts `NRC_REQUEST_OUT_OF_RANGE = 0x31`, `NRC_SECURITY_ACCESS_DENIED = 0x33`
in the scanner file (do NOT add to `uds_constants.ts` unless a matching map already exists —
Dev: check `core/constants/uds_nrc.ts` first and reuse if it exports these; if not, inline).

---

## 5. `ObdPidScanner` — `infrastructure/obd_pid_scanner.ts` (Dev-owned)

Consumes `IDeviceConnector.send(Buffer)` directly (Mode 01, NOT UDS). `@injectable()`,
`@inject(TYPES.DeviceConnector)`.

**PID number space per request block:** for support-PID `base` (0x00, 0x20, 0x40, …), the
response `41 <base> b0 b1 b2 b3` (6 bytes) encodes support for PIDs `base+1 … base+0x20`.
The 32 bits are big-endian across `b0 b1 b2 b3`; **MSB of `b0` = PID `base+1`**, LSB of `b3`
= PID `base+0x20`. Concretely, for bit index `k` in `0..31` (0 = MSB of b0):
`pid = base + 1 + k`, set iff `((data32 >> (31 - k)) & 1) === 1`, where
`data32 = (b0<<24)|(b1<<16)|(b2<<8)|b3`.

**Continuation:** the PID at `base + 0x20` (i.e. `0x20`, `0x40`, … `0xC0`) is the
"more-PIDs-supported" flag for the *next* block. If its bit is set, send the next block. Stop
after `0xC0` (last standard support PID) OR when the continuation bit is 0 OR abort.

**Request Buffers (exact):** `Buffer.from([0x01, base])` → `01 00`, `01 20`, `01 40`, ….
**Expected response:** first two bytes must be `0x41` and `base`; else throw `ProtocolError`
(`Unexpected Mode 01 response for PID ${base}`). Response length must be ≥ 6; else
`ProtocolError`.

**Algorithm (each helper ≤20 lines):**
```
scanSupportedPids(signal?):
  result: number[] = []
  base = 0x00
  loop:
    if signal?.aborted → break (return result-so-far, no throw — cooperative)
    resp = await connector.send(Buffer.from([0x01, base]))
    assertMode01(resp, base)                       // 41 base, len>=6
    data32 = resp.readUInt32BE(2)
    for k in 0..31:
      pid = base + 1 + k
      if bit k set → result.push(pid)
    continuationPid = base + 0x20
    if continuationPid NOT in result → break        // continuation bit clear
    if base >= 0xC0 → break
    base = continuationPid
  return result (ascending, unique)
```

**CA1 mapping:** `01 00` → `41 00 BE 1F A8 13`. `data32 = 0xBE1FA813`.
`0xBE = 1011 1110` → PIDs `0x01,0x03,0x04,0x05,0x06,0x07`; `0x1F = 0001 1111` →
`0x0C,0x0D,0x0E,0x0F,0x10` (5 bits set); `0xA8 = 1010 1000` → `0x11,0x13,0x15`; `0x13 = 0001 0011` →
`0x1C,0x1F,0x20`. Bit for PID `0x20` (LSB of b3) is **set** → scanner sends `01 20` next.
Returned `number[]` = all set PIDs across blocks, ascending. (Test provides a mock that
returns a terminating block for `01 20`, e.g. all-zero continuation bit, so the loop stops.)

Abort returns codes-so-far without throwing (mirrors DID scanner / RF8).

---

## 6. `UdsDidScanner` — `infrastructure/uds_did_scanner.ts` (Dev-owned)

`@injectable()`, `@inject(TYPES.ProtocolHandler)`. Implements `IUdsDidScanner`.

**Loop (BR1 — exactly one request in flight, sequential `for`):**
```
scanRange(start, end, opts):
  codes: DiscoveredCode[] = []
  const ecu = opts.ecuAddress ?? '7E0'
  const total = end - start + 1
  let found = 0
  for (let n = start; n <= end; n++):
    if opts.signal?.aborted → break               // CA7: resolve with codes-so-far, NO throw
    const code = await this.probe(n, ecu)          // one await = one in-flight request
    codes.push(code)
    if (code.status === 'SUPPORTED') found++
    emitProgress(opts.onProgress, {scanned: n - start + 1, total, found})   // RF9, every code
    if (n < end && !opts.signal?.aborted)
      await sleep(opts.delayMs)                     // RF7 pacing — AFTER the request, BEFORE next
  return codes
```

- **Where the delay sits:** *after* pushing the classified result and *before* the next
  iteration's request. This is what makes fake timers deterministic (CA8): each request
  completes, then `setTimeout(delayMs)` fires, then the next request goes out — never
  overlapping. No delay after the last DID. Use a module-local
  `sleep(ms) = new Promise(r => setTimeout(r, ms))` (same idiom as `uds_handler.ts`). With
  fake timers, tests advance `delayMs` between requests to assert the interval and no overlap.
- **Abort (CA7/RF8):** checked at loop top AND before sleeping. On abort the method
  **returns** the accumulated `codes` — it never throws. An in-flight request already awaited
  is allowed to finish and its result is included (one-in-flight invariant preserved).
- **`probe(n, ecu)` (≤20 lines) — the classification branch (§4 table):**
  ```
  const hex4 = n.toString(16).toUpperCase().padStart(4, '0')
  try:
    const buf = await this.protocol.readDataByIdentifier(`IDE${hex4}`)
    return DiscoveredCode.create({ kind:'DID', id:hex4, ecuAddress:ecu,
        status:'SUPPORTED', payloadLength:buf.length, sampleBytes:[...buf] })
  catch (e):
    if (e instanceof UDSNegativeResponseError) return this.classifyNrc(hex4, ecu, e.errorCode)
    if (e instanceof TimeoutError)
      return DiscoveredCode.create({ kind:'DID', id:hex4, ecuAddress:ecu, status:'INCONCLUSIVE' })
    throw e                                          // programmer/setup error — do not classify
  ```
  `classifyNrc(hex4, ecu, errorCode)`:
  - `0x31` → `{status:'NOT_SUPPORTED'}` (no nrc)
  - `0x33` → `{status:'LOCKED', nrc:0x33}`
  - else → `{status:'NEGATIVE', nrc:errorCode}`
- **Progress cadence (RF9):** emit **every** code (N=1). `total = end - start + 1`,
  `found` = running count of `SUPPORTED`. `emitProgress` no-ops when `onProgress` undefined.

> Note: this scanner does NOT open/close the UDS session — it assumes the session lifecycle
> is owned by the orchestrator/handler wiring. For the deterministic core the mock resolves
> `readDataByIdentifier` directly. (Session management on real HW is part of the deferred
> RF-HW path; do not add session calls here — keeps SRP and avoids double-session bugs.)

---

## 7. `CodeDiscoveryService` — `application/services/code_discovery_service.ts` (Dev-owned)

`@injectable()`. Injects the three interfaces (§0 constructor). No `new` of scanners/repo.

**`discover(input: DiscoverInput): Promise<DiscoveryReport>` — orchestration order (exact):**
```
const ecu = input.ecuAddress ?? '7E0'
const opts = { ...DEFAULT_DISCOVERY_OPTIONS, ...input.options }
1. pidCodes: DiscoveredCode[] = []
   if (opts.includePidScan):
     const pids = await this.pidScanner.scanSupportedPids(opts.signal)
     pidCodes = pids.map(p => DiscoveredCode.create({
        kind:'PID', id:p.toString(16).toUpperCase().padStart(2,'0'),
        ecuAddress:ecu, status:'SUPPORTED', payloadLength:0, sampleBytes:[] }))
     // PID support scan only proves the PID is supported; no payload captured → length 0, []
2. const didCodes = await this.didScanner.scanRange(
        opts.didRange.start, opts.didRange.end,
        { delayMs: opts.delayMs, ecuAddress: ecu, signal: opts.signal, onProgress: input.onProgress })
3. const previous = await this.repository.load(input.vehicleId, ecu)   // may be null (CA9)
4. const merged = this.merge(previous, [...pidCodes, ...didCodes])
5. const report = DiscoveryReport.create(input.vehicleId, ecu, merged)
6. await this.repository.save(report)
   return report
```

Each of steps must be a small private helper so `discover` stays ≤20 lines (extract
`scanPids`, `buildDidOpts`, `merge`).

**Merge rule (RF6/BR2 — exact, this is what Review targets):**
- Union by `identityKey()` (= `kind:ecuAddress:id`). Start from `previous?.codes ?? []`,
  keyed into a `Map<string, DiscoveredCode>`.
- For each freshly discovered code `fresh`:
  - if no existing entry → insert `fresh`.
  - if existing entry → keep the one with the **higher status priority**, defined as:
    ```
    priority: SUPPORTED=4, LOCKED=3, NEGATIVE=2, NOT_SUPPORTED=1, INCONCLUSIVE=0
    winner = priority(fresh) >= priority(existing) ? fresh : existing
    ```
  - Consequence (BR2/CA6): a stored `SUPPORTED` (4) is NEVER downgraded by a later
    `INCONCLUSIVE` (0) or `NOT_SUPPORTED` (1) — existing wins. A fresh `SUPPORTED` upgrades a
    stored `INCONCLUSIVE`. Ties (equal priority) take **fresh** (latest evidence of same
    strength wins, e.g. re-confirming SUPPORTED refreshes sampleBytes).
- Result: `[...map.values()]` in insertion order (previous codes first, then new ids).
- **Stats** are recomputed by `DiscoveryReport.create` from the merged list (§2). Do not
  carry forward old stats.

CA6 walk-through: scan1 → `0093 SUPPORTED` saved. scan2 → `0093 INCONCLUSIVE`.
`load` returns previous with `0093 SUPPORTED` (pri 4); fresh `INCONCLUSIVE` (pri 0);
`4 >= 0` false for fresh → existing wins → catalog keeps `SUPPORTED`. ✔

---

## 8. `FileCodeCatalogRepository` — `infrastructure/file_code_catalog_repository.ts` (Dev-owned)

Follows the `odx_formula_loader` idiom: `fs`/`path`, read/write at call time, fail-fast
wrapping errors in ONE domain error.

- **Constructor:** `constructor(private readonly baseDir: string = DEFAULT_CATALOG_DIR)`.
  `@unmanaged()` on the arg (plain path, not injected — same reason as `UDSHandlerOptions`).
  `export const DEFAULT_CATALOG_DIR = path.join(__dirname, 'catalog')`.
- **Path derivation per `(vehicleId, ecuAddress)`:** sanitize each segment to
  `[^A-Za-z0-9_.-] → '_'` (prevent traversal / invalid filenames), then
  `path.join(this.baseDir, `${safe(vehicleId)}__${safe(ecuAddress)}.json`)`.
  E.g. `('ibiza-6f','7E0')` → `<baseDir>/ibiza-6f__7E0.json`.
- **`save(report)`:** `fs.mkdirSync(baseDir, {recursive:true})`; write
  `JSON.stringify(report.toJSON(), null, 2)` with `fs.writeFileSync(path, json, 'utf-8')`.
  Wrap any fs error → `CatalogPersistenceError` (see below).
- **`load(vehicleId, ecuAddress)`:**
  - if `!fs.existsSync(path)` → return `null` (CA9 — nonexistent → null, NOT an error).
  - else read, `JSON.parse`, `DiscoveryReport.fromJSON(parsed)`. Wrap read/parse/validation
    failures → `CatalogPersistenceError`.
- **`CatalogPersistenceError` IS needed** (the SPEC explicitly allows adding it). New file
  `core/exceptions/catalog_persistence_error.ts`, extends `ProtocolError` is wrong domain →
  instead extend `Error` directly with the repo's own base is overkill; **decision:** extend
  the existing `Error` pattern with `statusCode = 500` and `cause`, mirroring `ProtocolError`
  shape:
  ```ts
  export class CatalogPersistenceError extends Error {
    readonly statusCode = 500;
    constructor(message: string, readonly cause?: unknown) {
      super(message);
      this.name = 'CatalogPersistenceError';
      Object.setPrototypeOf(this, CatalogPersistenceError.prototype);
    }
  }
  ```
  Messages: `Could not write catalog to "${path}": ${String(err)}` /
  `Could not read/parse catalog at "${path}": ${String(err)}`.

---

## 9. `DiscoveryOptions` config — `config.ts` (MODIFIED, Dev-owned)

Add to `config.ts` (exactly as §0): `DiscoveryOptions` interface + `DEFAULT_DISCOVERY_OPTIONS`
with `didRange {start:0x0000, end:0x00ff}`, `delayMs:30` (≥30 per NFR), `includePidScan:true`.
Do NOT read these from `process.env` (range/delay are per-call operator decisions — BR6);
defaults live as the exported constant, overridable via `discover(input.options)`. Keep the
existing `AppConfig`/`config`/`logger` exports untouched.

---

## 10. DI wiring — `di_types.ts` + `di_container.ts` (MODIFIED, Dev-owned)

**`di_types.ts` — add three symbols to `TYPES`:**
```ts
ObdPidScanner: Symbol.for('ObdPidScanner'),
UdsDidScanner: Symbol.for('UdsDidScanner'),
CodeCatalogRepository: Symbol.for('CodeCatalogRepository'),
CodeDiscoveryService: Symbol.for('CodeDiscoveryService')
```

**`di_container.ts` — bindings (add inside `createContainer`, after existing binds):**
```ts
// Scanners inject services (connector / protocol) → decorated @injectable, use .to()
container.bind<IObdPidScanner>(TYPES.ObdPidScanner).to(ObdPidScanner).inSingletonScope();
container.bind<IUdsDidScanner>(TYPES.UdsDidScanner).to(UdsDidScanner).inSingletonScope();

// Repository takes a plain path (baseDir), not injected services → toDynamicValue,
// same rationale as ODXTranslator/MapDidCodec above. @unmanaged() on baseDir.
container
  .bind<ICodeCatalogRepository>(TYPES.CodeCatalogRepository)
  .toDynamicValue(() => new FileCodeCatalogRepository())
  .inSingletonScope();

container
  .bind<CodeDiscoveryService>(TYPES.CodeDiscoveryService)
  .to(CodeDiscoveryService)
  .inSingletonScope();
```
Imports to add: the three interfaces, `ObdPidScanner`, `UdsDidScanner`,
`FileCodeCatalogRepository`, `CodeDiscoveryService`. `@unmanaged()` needed on
`FileCodeCatalogRepository`'s `baseDir` (Inversify would otherwise try to resolve it). The
scanners' single injected arg uses `@inject(TYPES.DeviceConnector)` /
`@inject(TYPES.ProtocolHandler)` — no `@unmanaged()`.

---

## 11. File manifest (CREATE vs MODIFY; owner)

**Tests-owned (`tests/` — Tests agent ONLY writes these):**

| File | Contents |
|---|---|
| `tests/mocks/discovery_responses.ts` | `PID_SUPPORT_00`, a `PID_SUPPORT_20` terminator, `DID_SUPPORTED`, `DID_OUT_OF_RANGE`, `DID_LOCKED` buffers (SPEC §Mock Responses) |
| `tests/unit/discovered_code.test.ts` | VO validation: hex format, coherence (payload iff SUPPORTED, nrc iff NEGATIVE/LOCKED), `equals`/`identityKey`, `toJSON`/`fromJSON` |
| `tests/unit/discovery_report.test.ts` | stats derivation, JSON round-trip shape (§2) |
| `tests/unit/obd_pid_scanner.test.ts` | bitmask parse (all-1/all-0/mixed), CA1 `41 00 BE 1F A8 13` → PID list + continuation to `01 20`, abort |
| `tests/unit/uds_did_scanner.test.ts` | 5 classification branches (CA2–CA5), pacing w/ fake timers (CA8, no overlap), AbortSignal mid-range (CA7) |
| `tests/unit/file_code_catalog_repository.test.ts` | round-trip save/load (CA9), load nonexistent → null (use a temp dir via constructor `baseDir`) |
| `tests/integration/code_discovery_service.test.ts` | end-to-end mocked: PID+DID scan + merge + persist; re-scan merge preserves SUPPORTED (CA6) |

**Dev-owned (`src/` — Dev agent ONLY writes these):**

| File | CREATE/MOD | Contents |
|---|---|---|
| `core/value_objects/discovered_code.ts` | CREATE | `DiscoveredCode` VO + types (§1) |
| `core/value_objects/discovery_report.ts` | CREATE | `DiscoveryReport` VO (§2) |
| `core/interfaces/obd_pid_scanner.ts` | CREATE | `IObdPidScanner` |
| `core/interfaces/uds_did_scanner.ts` | CREATE | `IUdsDidScanner`, `DidScanOptions`, `DidScanProgress` |
| `core/interfaces/code_catalog_repository.ts` | CREATE | `ICodeCatalogRepository` |
| `core/exceptions/catalog_persistence_error.ts` | CREATE | `CatalogPersistenceError` (§8) |
| `core/exceptions/parse_error.ts` | MODIFY | add `InvalidDiscoveredCodeError` (§1) |
| `infrastructure/obd_pid_scanner.ts` | CREATE | `ObdPidScanner` (§5) |
| `infrastructure/uds_did_scanner.ts` | CREATE | `UdsDidScanner` (§6) |
| `infrastructure/file_code_catalog_repository.ts` | CREATE | `FileCodeCatalogRepository` (§8) |
| `application/services/code_discovery_service.ts` | CREATE | `CodeDiscoveryService` (§7) |
| `config.ts` | MODIFY | `DiscoveryOptions` + `DEFAULT_DISCOVERY_OPTIONS` (§9) |
| `di_types.ts` | MODIFY | +4 symbols (§10) |
| `di_container.ts` | MODIFY | +4 bindings (§10) |

Tests and Dev touch **disjoint** paths (`tests/` vs `src/`). `did_codec.ts` /
`defaultDidMap()` are NOT deleted (SPEC integration note).

**Dev must verify `core/exceptions/parse_error.ts`** exports a `ParseError` base and
`InvalidDiagnosticIdentifierError` (confirmed referenced by `diagnostic_identifier.ts`); add
`InvalidDiscoveredCodeError` alongside in the same idiom.

---

## Verification command
```
cd packages/backend && ../../node_modules/.bin/jest.cmd --silent
```
Coverage ≥80% on all new classes (jest.config.js threshold). Tests above cover every branch.
