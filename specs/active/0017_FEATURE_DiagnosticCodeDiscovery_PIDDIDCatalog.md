# SPEC: Diagnostic Code Discovery — PID/DID Scanner + Persistent Catalog

> **Status: PARTIAL (deterministic core completed 2026-07-08; RF-HW deferred to a hardware session).**

## Objective
Automatically discover which diagnostic codes (standard OBD-II PIDs and proprietary VAG UDS DIDs) the Seat Ibiza's ECU responds to, classify each response and persist the result in a catalog reusable per vehicle and ECU — replacing the current hardcoded DID map (`MapDidCodec` with 2 entries) with a discovered catalog.

## Problem/Context
Today the system only knows how to read the DIDs a human entered by hand in `defaultDidMap()` (`IDE00193`, `IDE00201`). This has two serious limits:

1. **Standard OBD-II PIDs (SAE J1979)** are defined by the standard, but **not every ECU supports all of them** — the car has to be asked which ones it answers (support bitmask in PID `0x00`/`0x20`/`0x40`…).
2. **Proprietary VAG DIDs** (the Ibiza's real measuring blocks: HVAC pressure, compressor current, etc.) **are neither public nor derivable** — SPEC 0003 itself (D2) already documented that the `string→bytes` map is not arithmetic. The only reliable way to know which DIDs exist on this ECU is to **sweep the range with `0x22` and record which ones return a positive `0x62` response**.

Without a discoverer + catalog:
- Every new DID requires editing code and recompiling (violates 0004 RF8's scalability goal).
- We do not know what data a specific vehicle really offers until we try it by hand.
- There is no way to bootstrap support for a new OEM/model without manual reverse engineering.

This is the step that turns "read the 2 sensors we know" into "inventory everything the ECU exposes".

## Scope reconciliation (hardware spike vs. deterministic core)

Following CLAUDE.md §4.2 ("spike/hardware SPEC → orchestrate only the deterministic core"), this SPEC explicitly separates what is testable headless from what requires a real car. **Only the deterministic portion is orchestrated.** The SPEC stays in `specs/active/` as **partial** until a hardware session.

### IN scope (deterministic, testable with mocked `IDeviceConnector`/`IProtocolHandler`)
- OBD-II PID sweep logic (building Mode 01 frames, tracking the continuation bitmask).
- UDS DID sweep logic (range iteration, sending `22 hi lo`, response classification by `0x62`/`0x7F`/timeout).
- Classification and modeling of results (`DiscoveredCode`).
- Catalog persistence (repository + idempotent merge between scans).
- Scan pacing/cancellation (configurable delay, one request in flight at a time, abort).
- Progress emission (scanned/total/found events) for a future UI.

### OUT of scope (deferred to a hardware session — Vgate iCar Pro + Ibiza 6F)
- Real execution of the scan on the car and validation that the discovered DIDs match reality.
- Confirmation of the ELM327/Vgate's ISO-TP multiframe behavior (auto-reassembly vs. raw) — depends on the physical firmware. The reassembly logic, if needed, is specified separately.
- **Semantic mapping** DID→meaning (which sensor each discovered DID is) — requires real ODX or empirical correlation with the vehicle.
- `SecurityAccess` (`0x27`) to unlock DIDs that return NRC `0x33` (they are **recorded as "exists-but-locked"**, not unlocked).
- Multi-ECU sweep by CAN addressing (0x7E0–0x7E7). This core scans **the currently connected ECU**; `ecuAddress` is modeled as a catalog field for when the transport supports addressing.

## Functional Requirements

### Deterministic core (to implement)
- [x] RF1: Scan OBD-II Mode 01 PID support — send `01 00`, parse the 32-bit bitmask, and follow the continuation PIDs (`0x20`, `0x40`, `0x60`, `0x80`, `0xA0`, `0xC0`) until the continuation bit is 0 — `ObdPidScanner.scanSupportedPids(): Promise<number[]>` ✓ verified
- [x] RF2: Scan a range of UDS DIDs — for each DID in `[start, end]`, send `22 hi lo` and classify the response — `UdsDidScanner.scanRange(start, end): Promise<DiscoveredCode[]>` ✓ verified
- [x] RF3: Classify DID response: positive `0x62` → `SUPPORTED` (capture length + sample bytes); NRC `0x31` (requestOutOfRange) → `NOT_SUPPORTED`; NRC `0x33` (securityAccessDenied) → `LOCKED`; other NRC → `NEGATIVE` (store the NRC); timeout → `INCONCLUSIVE` ✓ verified
- [x] RF4: Model each finding as an immutable `DiscoveredCode` VO `{ kind, id, ecuAddress, status, payloadLength?, sampleBytes?, nrc? }` ✓ verified
- [x] RF5: Persist the catalog per `(vehicleId, ecuAddress)` — `ICodeCatalogRepository.save()` / `load()` ✓ verified
- [x] RF6: Idempotent merge on re-scan — union by `id`; a `SUPPORTED` finding is never downgraded to `NOT_SUPPORTED` by a later `INCONCLUSIVE` (timeouts do not erase confirmed knowledge) ✓ verified
- [x] RF7: Configurable pacing — minimum delay between requests and **a single request in flight** (the bus is serial); configurable DID range (do not hardcode 0x0000–0xFFFF) ✓ verified
- [x] RF8: Cooperative cancellation — a long scan can be aborted (`AbortSignal`), returning what was discovered so far ✓ verified
- [x] RF9: Emit progress — callback/event `{ scanned, total, found }` every N codes, for future UI consumption ✓ verified
- [x] RF10: Orchestrate a full scan (PIDs + DIDs) and persist — `CodeDiscoveryService.discover(options): Promise<DiscoveryReport>` ✓ verified

### Deferred to hardware (documented, NOT implemented now)
- [ ] RF-HW1: Run a real `discover()` against Vgate + Ibiza and validate the resulting catalog — **deferred to hardware session**
- [ ] RF-HW2: Confirm ISO-TP multiframe reassembly of the physical transport — **deferred to hardware session**
- [ ] RF-HW3: Semantic DID→sensor mapping (populate `odx_formulas.json` from the catalog) — **deferred to hardware session**

> **Hardware session note 2026-07-30**: the user ran discovery **in the Android app** (the mobile port of `CodeDiscoveryService`, SPECs 0028/0036) and detected **many** sensors without aborting → RF-HW1 (run a real `discover()` and obtain a catalog) is **strongly validated by proxy** via the mobile port (this SPEC 0017 is the backend one, frozen). BUT: **RF-HW2** (ISO-TP multi-frame reassembly) **was not exercised** (still out of the codec's scope — future feature, see note in 0038) and **RF-HW3** (semantic DID→value mapping) **remains unvalidated**: the user observed that some live values are shown **differently from the car's display**, which points precisely to decoding/scaling or mapping to be tuned. That is why the SPEC is **not closed**. Concern recorded as an observation 2026-07-30 (candidate for a decoding verification SPEC).

## Non-Functional Requirements
- **Bus safety**: never more than one request in flight; default delay ≥ 30ms between requests so as not to saturate the CAN/ELM327
- **Determinism**: all scan/classification/merge logic testable without hardware, with mocked `IDeviceConnector`/`IProtocolHandler`
- **Scalability**: support ranges of thousands of DIDs without loading everything into memory at once (streaming results via progress callback)
- **Compliance**: SAE J1979 (Mode 01 PID support), ISO 14229-1 (UDS `0x22`/NRC)
- **Idempotency**: re-scanning does not corrupt or lose the previous catalog
- **Config-driven**: scan range, delay, and persistence path come from configuration, not from constants in code

## Acceptance Criteria
- [x] CA1: `scanSupportedPids()` with response `41 00 BE 1F A8 13` → returns the list of PIDs whose bits are 1, and includes following to `01 20` because the continuation bit (PID 0x20) is 1 — ✓ verified with mock
- [x] CA2: `scanRange(0x0090, 0x0093)` with a DID that responds `62 00 93 18` → a `DiscoveredCode { kind:'DID', id:'0093', status:'SUPPORTED', payloadLength:1, sampleBytes:[0x18] }` — ✓ verified
- [x] CA3: DID that responds `7F 22 31` → `DiscoveredCode { status:'NOT_SUPPORTED' }` — ✓ verified
- [x] CA4: DID that responds `7F 22 33` → `DiscoveredCode { status:'LOCKED', nrc:0x33 }` — ✓ verified
- [x] CA5: DID that times out → `DiscoveredCode { status:'INCONCLUSIVE' }`, and the scan continues with the next DID (does not abort) — ✓ verified
- [x] CA6: Merge — scan 1 marks `0093` as `SUPPORTED`; scan 2 returns it as `INCONCLUSIVE` (timeout) → the catalog keeps `SUPPORTED` (RF6) — ✓ verified
- [x] CA7: `AbortSignal.abort()` mid-scan → `scanRange` resolves with the codes discovered up to that point, without throwing — ✓ verified
- [x] CA8: Pacing — with delay=30ms configured, sends to the connector respect the minimum interval (verified with fake timers) and there are never 2 overlapping requests — ✓ verified
- [x] CA9: Persistence — `save()` followed by `load()` for the same `(vehicleId, ecuAddress)` returns an equivalent catalog (round-trip) — ✓ verified
- [x] CA10: Tests cover success, each classification branch, merge, cancellation and persistence round-trip; coverage ≥80% in the new classes — ✓ 99% statements, 100% branches/functions

## Architectural Constraints
- **SOLID / ISP**: minimal, separate interfaces — `IObdPidScanner`, `IUdsDidScanner`, `ICodeCatalogRepository` (Core), implementations in Infrastructure
- **Clean Arch**: `CodeDiscoveryService` (Application) injects the interfaces; it does not create scanners or repos with `new`
- **DI**: reuse the existing Inversify pattern (`di_container.ts`, `TYPES`); beware of non-injected constructor args → `@unmanaged()` (SPEC 0003 lesson)
- **Reuse**: `UdsDidScanner` consumes the existing `IProtocolHandler` for `readDataByIdentifier`; `ObdPidScanner` consumes `IDeviceConnector` directly (Mode 01 is not UDS `0x22`) — do NOT duplicate `UDSHandler`'s timeout/retry logic
- **OCP**: adding a code type or a new classification strategy must not require touching the orchestrator
- **No hardcoding**: DID range and delay in config

## Domain Entities & Value Objects

### Value Objects (Core)
- `DiscoveredCode`
  - `kind`: `'PID' | 'DID'`
  - `id`: string (e.g. `'0C'` for the RPM PID, `'0093'` for a DID)
  - `ecuAddress`: string (e.g. `'7E0'`; by default the connected ECU)
  - `status`: `'SUPPORTED' | 'NOT_SUPPORTED' | 'LOCKED' | 'NEGATIVE' | 'INCONCLUSIVE'`
  - `payloadLength?`: number (if SUPPORTED)
  - `sampleBytes?`: number[] (first captured response, for inspection)
  - `nrc?`: number (if NEGATIVE/LOCKED)
  - validates the `id` format (hex) and coherence (`payloadLength` only if SUPPORTED)

- `DiscoveryReport`
  - `vehicleId`, `ecuAddress`
  - `codes`: `DiscoveredCode[]`
  - `stats`: `{ scanned, supported, locked, inconclusive }`

### Config
- `DiscoveryOptions`
  - `didRange`: `{ start: number; end: number }`
  - `delayMs`: number
  - `includePidScan`: boolean
  - `signal?`: AbortSignal

### Exceptions (Core)
- reuse existing `TimeoutError`, `UDSNegativeResponseError`, `ProtocolError`; **do not** create new ones except `CatalogPersistenceError` if the repo requires it

## Services Involved

### Infrastructure
- `ObdPidScanner implements IObdPidScanner` — Mode 01 support bitmask over `IDeviceConnector`
- `UdsDidScanner implements IUdsDidScanner` — `0x22` sweep over `IProtocolHandler` + response classification
- `FileCodeCatalogRepository implements ICodeCatalogRepository` — JSON persistence (`odx_formulas.json` pattern / 0004's fail-fast loader), with path per `(vehicleId, ecuAddress)`

### Application
- `CodeDiscoveryService` — orchestrates PID scan + DID scan, applies pacing/cancellation, merges and persists; emits progress

### Interfaces (Core)
- `IObdPidScanner { scanSupportedPids(signal?): Promise<number[]> }`
- `IUdsDidScanner { scanRange(start, end, opts): Promise<DiscoveredCode[]> }`
- `ICodeCatalogRepository { save(report): Promise<void>; load(vehicleId, ecuAddress): Promise<DiscoveryReport | null> }`

## Business Rules
- BR1: **A single request in flight** — the diagnostic bus is serial; never parallelize sends
- BR2: A confirmed `SUPPORTED` is not downgraded by a later `INCONCLUSIVE` (RF6) — timeouts are noise, not evidence of absence
- BR3: NRC `0x31` (requestOutOfRange) is the canonical "DID does not exist" signal in VAG UDS
- BR4: NRC `0x33` (securityAccessDenied) means "exists but locked" — it is valuable information, cataloged as `LOCKED`
- BR5: A timeout does NOT abort the scan — `INCONCLUSIVE` is recorded and it continues (0003's BR3 says "close session and reconnect" on a timeout of a one-off read; here, in a mass sweep, continuing is prioritized)
- BR6: The DID range is bounded by configuration; sweeping the whole 0x0000–0xFFFF (65536 requests × 30ms ≈ 33 min) is an explicit operator decision, not the default

## Data Flow

```
┌──────────────────────────────────────────────────────────┐
│ Application: CodeDiscoveryService.discover(options)        │
│                                                            │
│  1. (if includePidScan) ObdPidScanner.scanSupportedPids() │
│     ├─ send [0x01,0x00] → resp [0x41,0x00, BE,1F,A8,13]  │
│     ├─ parse bitmask → PIDs 0x01..0x20 supported          │
│     └─ if bit 0x20 set → send [0x01,0x20] → repeat        │
│                    ↓ number[] of PIDs                      │
│  2. UdsDidScanner.scanRange(start, end, {delay, signal})  │
│     └─ for each DID:                                       │
│        ├─ IProtocolHandler.readDataByIdentifier(did)     │
│        ├─ 62 xx xx <data> → SUPPORTED (len, sample)      │
│        ├─ 7F 22 31       → NOT_SUPPORTED                  │
│        ├─ 7F 22 33       → LOCKED                         │
│        ├─ timeout        → INCONCLUSIVE (continues)      │
│        ├─ emit progress {scanned,total,found}            │
│        └─ await delay(delayMs)  ← pacing                  │
│                    ↓ DiscoveredCode[]                     │
│  3. merge(previous catalog, findings)  ← RF6/BR2         │
│                    ↓ DiscoveryReport                      │
│  4. ICodeCatalogRepository.save(report)                  │
└──────────────────────────────────────────────────────────┘
                    ↓ UDS/OBD over BLE (deferred to HW)
              Vgate iCar Pro → CAN → Seat Ibiza (ECU 7E0)
```

## Affected Files (plan; reconcile against disk before orchestrating)

### Core
- `packages/backend/src/core/value_objects/discovered_code.ts` (NEW)
- `packages/backend/src/core/value_objects/discovery_report.ts` (NEW)
- `packages/backend/src/core/interfaces/obd_pid_scanner.ts` (NEW)
- `packages/backend/src/core/interfaces/uds_did_scanner.ts` (NEW)
- `packages/backend/src/core/interfaces/code_catalog_repository.ts` (NEW)
- `packages/backend/src/core/exceptions/catalog_persistence_error.ts` (NEW, if applicable)

### Infrastructure
- `packages/backend/src/infrastructure/obd_pid_scanner.ts` (NEW)
- `packages/backend/src/infrastructure/uds_did_scanner.ts` (NEW)
- `packages/backend/src/infrastructure/file_code_catalog_repository.ts` (NEW)

### Application
- `packages/backend/src/application/services/code_discovery_service.ts` (NEW)

### DI & Config
- `packages/backend/src/di_container.ts` (MODIFIED — new TYPES + bindings)
- `packages/backend/src/config.ts` (MODIFIED — `DiscoveryOptions` defaults)

### Integration note
- The current `MapDidCodec`/`defaultDidMap()` (`did_codec.ts`) is **not deleted** in this SPEC; it is kept as a fallback. Replacing the hardcoded map with the discovered catalog is a later step (requires the RF-HW3 semantic mapping).

## Required Tests

### Unit Tests
- [ ] `ObdPidScanner`: bitmask parsing (all-1, all-0, mixed), continuation tracking, cut-off when the continuation bit = 0
- [ ] `UdsDidScanner`: each classification branch (SUPPORTED/NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE)
- [ ] `UdsDidScanner`: pacing with fake timers (respects delayMs, no overlap)
- [ ] `UdsDidScanner`: cancellation by AbortSignal mid-range
- [ ] `DiscoveredCode`: validation of hex format and payloadLength/status coherence
- [ ] idempotent merge: SUPPORTED not downgraded by INCONCLUSIVE (RF6/BR2)
- [ ] `FileCodeCatalogRepository`: save/load round-trip; load of nonexistent → null

### Integration Tests
- [ ] `CodeDiscoveryService.discover()` with mocked `IDeviceConnector`/`IProtocolHandler`: PID scan + DID scan + merge + persist end-to-end
- [ ] Re-scan: second `discover()` merges onto the first's catalog without loss

### Mock Responses
```typescript
// tests/mocks/discovery_responses.ts
export const PID_SUPPORT_00 = Buffer.from([0x41, 0x00, 0xBE, 0x1F, 0xA8, 0x13]);
export const DID_SUPPORTED   = Buffer.from([0x62, 0x00, 0x93, 0x18]);
export const DID_OUT_OF_RANGE= Buffer.from([0x7F, 0x22, 0x31]);
export const DID_LOCKED      = Buffer.from([0x7F, 0x22, 0x33]);
```

## Estimated Effort
- [X] M (1-2 days) — deterministic core only
- [ ] L (3-5 days)

**Expected agent wall-clock**: ~110-140 minutes (calibrate: recent history ~4-5x below the range, see CLAUDE.md §4.1 and `docs/LESSONS.md §2`)

**Note**: the hardware portion (RF-HW1..3) does NOT count in this estimate — it is a later session with the car.

---

## Technical Notes

### OBD-II Mode 01 — PID support bitmask
```
Request : 01 00
Response: 41 00 BE 1F A8 13
          │  │  └────┬────┘
          │  │       └ 4 bytes = 32 bits, one per PID 0x01..0x20
          │  └ echo PID 0x00
          └ 0x40 + 0x01 (positive response of Mode 01)

Most significant bit of byte 1 = PID 0x01. If the bit for PID 0x20 is 1,
the ECU supports more PIDs → repeat with "01 20", then "01 40", etc.
```

### UDS ReadDataByIdentifier — classification
```
22 00 93            → request DID 0x0093
62 00 93 18         → SUPPORTED (payload 1 byte: 0x18)
7F 22 31            → NOT_SUPPORTED (requestOutOfRange)
7F 22 33            → LOCKED (securityAccessDenied)
(no response)       → INCONCLUSIVE (timeout)
```

### Why a sweep and not a fixed list
The DID→bytes mapping is not arithmetic (SPEC 0003 D2) and VAG does not publish the catalog. Sweeping with NRC classification is the community's standard method (VCDS/OpenOBD) for inventorying an unknown ECU. Semantic mapping (what each discovered DID measures) is a separate problem, deferred to hardware + ODX.

## Design Decisions
- **PID scan via `IDeviceConnector` directly**: Mode 01 is not UDS; reusing `IProtocolHandler` would force session semantics that Mode 01 does not have
- **DID scan via `IProtocolHandler`**: reuses the already proven timeout/retry/NRC parsing of `UDSHandler` (do not reinvent)
- **Timeout = INCONCLUSIVE, not error**: in a mass sweep, aborting on a timeout would lose all progress
- **Conservative merge (BR2)**: confirmed knowledge wins over noise; allows incremental scans
- **JSON persistence first**: follows the `odx_formulas.json` pattern; migratable to SQLite (SPEC 0007) without changing the `ICodeCatalogRepository` interface
- **`ecuAddress` in the model from the start**: even though the current transport is single-ECU, it avoids a schema migration when multi-ECU arrives

## Future Roadmap
- **HW phase**: run the real scan, validate against the Ibiza, confirm ISO-TP multiframe
- **Semantic mapping**: correlate discovered DIDs with ODX/label files → populate `odx_formulas.json` automatically
- **SecurityAccess**: unlock `LOCKED` DIDs via `0x27` (requires the OEM's seed/key)
- **Multi-ECU**: sweep 0x7E0–0x7E7 when the transport supports addressing
- **Catalog UI**: screen showing the discovered inventory (consumes RF9 progress)

---

## Prompt-Score (spec-writer self-evaluation)

- **Clarity: 9/10** — objective in one sentence, explicit core/hardware separation, each RF with a signature
- **Specificity: 9/10** — exact contracts (VOs, interfaces, classification by NRC), concrete mocks, verifiable ACs
- **Context: 9/10** — links to the real 0003/0004 verified on disk, explains why sweep vs. list
- **Actionability: 8/10** — orchestrable headless as is; the HW part is clearly deferred
- **Scope: 8/10** — M bounded to the deterministic core; risk of growing if semantic mapping slips in (mitigated by the Reconciliation section)

**Overall score: 8.6/10 → PASS (≥7)**

---

## Retrospective

**Tier**: full 5+1 (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → Retrospective Sonnet), only on the deterministic core (RF1-RF10/CA1-CA10). The "Scope reconciliation" section was already resolved on entering orchestration — zero round trips with the user to descope RF-HW1..3.

**What went well**: the "exact contracts = green on the first try" pattern (the Architect persisted the full contract to `docs/design/0017_design.md`, Tests∥Dev on disjoint `tests/` vs `src/`) worked again — Dev reported zero deviations and a clean typecheck. Review, aimed at wiring/correctness, caught an immutability leak in `DiscoveredCode` (the constructor did not defensively copy `sampleBytes`) without any specific additional instruction.

**What did not go well (3 frictions, detail in `docs/RETROSPECTIVE.md` entry 0017 and `docs/LESSONS.md`)**:
1. A hand-computed worked example in the contract (`0x1F → 6 PIDs`, incorrect calculation; `0x1F` has 5 bits set) was transcribed by Tests as an oracle, producing 2 red tests even though the normative formula and Dev's implementation were correct. A 3rd test failed due to a malformed continuation mock (echo `0x00` instead of `0x20`). Fixed in tests + in the design doc itself. → `docs/LESSONS.md §14`.
2. Docs (Haiku) produced duplicated/guessed stats in `PROJECT_METADATA.json` (`tests_backend: 492` confusing project-node with package-combined; `total_tests: 584` instead of 590) because it was not given the already-computed per-jest-project breakdown — corrected by the orchestrator via `jest --selectProjects`. → `docs/LESSONS.md §15`.
3. (Minor, no new rule) Review confirmed that the focus on wiring/correctness (§12) also catches classic VO gaps. → `docs/LESSONS.md §16`.

**Wall-clock**: estimated ~110-140 min (deterministic core) vs. actual ~12 min of active engineering agents (Architect+Tests∥Dev+Review) — within the ~4-5x-below pattern. Docs was an outlier of ~22 min, nearly matching the whole estimate by itself, and was also the source of friction #2.

**Status reminder**: this SPEC stays **PARTIAL** in `specs/active/`, it is NOT moved to `completed/`. RF-HW1 (real Vgate+Ibiza execution), RF-HW2 (confirm ISO-TP multiframe) and RF-HW3 (semantic DID→sensor mapping) remain pending a session with real hardware.
