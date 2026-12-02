# Architecture Contract — SPEC 0036: Discovery reads DIDs raw (UDS 0x22), without the semantic codec

**Architect**: orchestrator (Opus 4.8), context-pack loaded 2026-07-29.
**Bug**: `UdsDidScanner.probe()` reads each DID via `handler.readDataByIdentifier('IDE####')` -> `MapDidCodec` only maps 3 DIDs -> `UnknownDidError` on DID `0x0000` -> the `catch` (only `UDSNegativeResponseError`/`TimeoutError`) re-throws it -> aborts ALL of discovery. Fix: read raw with `raw_read_codec` (0033) over the connector, like `ObdPidScanner`.

---

## §0. Call-site grep (rule §35/§36/§44 — mandatory)

Touched symbol: **`UdsDidScanner` constructor** (goes from `IProtocolHandler` to `IDeviceConnector`). Consumers in `src/`:

1. `services/discovery_runner.ts:50` — `new UdsDidScanner(withQueuedTransport(session.handler, 'readDataByIdentifier'))`. **MODIFIED** -> `new UdsDidScanner(withQueuedTransport(session.connector, 'send'))`.
2. `services/discovery_runner.test.ts:45` — `expect(MockedUdsDidScanner).toHaveBeenCalledWith(fakeSession.handler)`. **UPDATED** -> `fakeSession.connector`. (The `withQueuedTransport` Proxy is transparent to Jest equality — `fakeSession.connector = { id: 'connector' }` matches just as `handler` matches today.) The test's header comment (lines 5-6) mentions `UdsDidScanner(session.handler)` -> update to `session.connector` for consistency.
3. `application/services/code_discovery_service.ts:38` — receives `IUdsDidScanner` (calls `scanRange`). **DOES NOT change** (the constructor is not in the interface; `scanRange` intact).
4. `application/services/code_discovery_service.test.ts` — mocks `IUdsDidScanner` via `scanRange`. **DOES NOT change**.
5. **`core/interfaces/uds_did_scanner.ts`** — the interface declares ONLY `scanRange(start,end,opts)`, not the constructor. **DOES NOT change** (the SPEC listed it as a "possible adjustment"; not needed).

**Divergence Affected Files vs. real tree (rule §6)**: the SPEC (line 43) assumes a pre-existing `uds_did_scanner.test.ts` "to update". It **DOES NOT EXIST** — the scanner was ported to mobile (SPEC 0028) without its unit test; today it is only covered indirectly by `code_discovery_service.test.ts` with an interface mock. => Tests **CREATES** a new `packages/mobile/src/infrastructure/uds_did_scanner.test.ts` (net coverage of the fixed behaviour), it does not "update" it.

**Mutex (§44)**: after the change, both `ObdPidScanner` and `UdsDidScanner` receive `withQueuedTransport(session.connector, 'send')` — two distinct Proxies over the SAME connector, both routing `send` through the shared `enqueueTransportOp` (module-level `queueTail` of `sensor_reader`). Global serialization preserved; no scanner bypasses the queue.

---

## §1. Architect decision — error taxonomy of `probe` (extends RF3, grounded in CA5)

**Context**: RF3/CA2 enumerate SUPPORTED / `7F`->NRC / timeout->INCONCLUSIVE. But on real hardware, an **unsupported** DID frequently returns **NO DATA** (the ECU does not respond), which `decodeElm327ToUds` converts into **`Elm327Error`** (`elm327_codec.ts:19`), NOT into `UDSNegativeResponseError` nor `TimeoutError`. With the current `catch`, that `Elm327Error` would be re-thrown -> discovery **would abort all the same** — reintroducing the bug by another route and violating **CA5** ("sweeps the range without aborting").

**Decision (COMMIT)**: the `catch` of `probe()` classifies **`Elm327Error` -> `INCONCLUSIVE`** (together with `TimeoutError`). Justification: (1) NO DATA = "the ECU did not answer this DID" = a normal result when sweeping arbitrary DIDs, semantically INCONCLUSIVE (distinct from `NOT_SUPPORTED`, which is the explicit `7F 22 31`). (2) CA5 requires not aborting; the sweep is best-effort. **Documented tradeoff**: `Elm327Error` is a single class (NO DATA, CAN ERROR, UNABLE TO CONNECT, unparseable hex... distinguished only by message), so a persistent transport failure during the sweep would produce an "all INCONCLUSIVE" result instead of a hard error — acceptable for a discovery feature (clear signal that something is wrong, without a crash), and connection health is monitored in another layer. The reconnection desync (`"OK"`/unparseable) is the domain of **SPEC 0037**, not this one.

**Deliberately out of scope**: a "pure" `ProtocolError` from `parseUdsReadResponse` (malformed echo `0x62`/wrong DID) is NOT caught here — it is a protocol desync (0037 territory), not an "unsupported DID". It is re-thrown as today.

---

## §2. `infrastructure/uds_did_scanner.ts` (MODIFIED)

### Imports
- Remove `IProtocolHandler`. Add:
  - `import { IDeviceConnector } from '@/core/interfaces/device_connector';`
  - `import { buildUdsReadRequest, parseUdsReadResponse } from '@/infrastructure/raw_read_codec';`
  - `import { Elm327Error } from '@/infrastructure/ble/elm327_errors';`
- Keep `UDSNegativeResponseError`, `TimeoutError`, interface types, `DiscoveredCode`, NRC constants.

### Constructor
```ts
constructor(private readonly connector: IDeviceConnector) {}
```

### `probe(n, ecu)` — raw read
```ts
private async probe(n: number, ecu: string): Promise<DiscoveredCode> {
  const hex4 = n.toString(16).toUpperCase().padStart(4, '0');
  const hi = (n >> 8) & 0xff;
  const lo = n & 0xff;
  try {
    const resp = await this.connector.send(buildUdsReadRequest(hi, lo));
    const data = parseUdsReadResponse(resp, hi, lo); // 0x62+DID echo validated; 0x7F -> UDSNegativeResponseError
    return DiscoveredCode.create({
      kind: 'DID', id: hex4, ecuAddress: ecu, status: 'SUPPORTED',
      payloadLength: data.length, sampleBytes: [...data]
    });
  } catch (e) {
    if (e instanceof UDSNegativeResponseError) return this.classifyNrc(hex4, ecu, e.errorCode);
    if (e instanceof TimeoutError || e instanceof Elm327Error) {
      return DiscoveredCode.create({ kind: 'DID', id: hex4, ecuAddress: ecu, status: 'INCONCLUSIVE' });
    }
    throw e; // ProtocolError from a malformed echo (desync, 0037) propagates
  }
}
```
- `classifyNrc`, `scanRange`, `emitProgress`, `sleep` **unchanged**. `id` remains `hex4` without a prefix (RF5). `ecu` remains metadata (ECU targeting goes via ATSH on the connector, not in `22 hi lo`).
- Update the class docblock (lines 15-29): it no longer formats `IDE####` nor goes through `MapDidCodec`; it reads `22 hi lo` raw over the connector (same pattern as `ObdPidScanner`); NO DATA/`Elm327Error` -> INCONCLUSIVE (see §1). Delete the note "Real-hardware gap deferred to RF-HW" (already resolved).

## §3. `services/discovery_runner.ts` (MODIFIED)
Line 50:
```ts
new UdsDidScanner(withQueuedTransport(session.connector, 'send')),
```
(`withQueuedTransport` and everything else intact.)

## §4. Tests

### `infrastructure/uds_did_scanner.test.ts` (NEW — Tests creates it)
Mock: an `IDeviceConnector` with `send: jest.fn()`. Minimal double; the scanner only uses `send`. Cases (cover CA1/CA2/CA3):
| Case | `send` mock setup | Assertion |
|---|---|---|
| **CA1** does not abort + one code per DID | `send` resolves `Buffer.from([0x62, hi, lo, 0x18])` for any DID | `scanRange(0x0000, 0x0005, {delayMs:0})` returns 6 `DiscoveredCode`s, **does not throw `UnknownDidError`** |
| **CA3** exact request bytes | same | after a `scanRange(0x0093,0x0093,...)`, `send` was called with `Buffer.from([0x22, 0x00, 0x93])` (check `mock.calls[0][0]`) |
| **CA2 SUPPORTED** | `send`->`Buffer.from([0x62,0x00,0x93,0x18])` | code `{status:'SUPPORTED', payloadLength:1, sampleBytes:[0x18]}` |
| **CA2 NOT_SUPPORTED** | `send`->`Buffer.from([0x7F,0x22,0x31])` | `{status:'NOT_SUPPORTED'}` |
| **CA2 LOCKED** | `send`->`Buffer.from([0x7F,0x22,0x33])` | `{status:'LOCKED', nrc:0x33}` |
| **CA2 NEGATIVE** | `send`->`Buffer.from([0x7F,0x22,0x78])` | `{status:'NEGATIVE', nrc:0x78}` |
| **CA2 INCONCLUSIVE (timeout)** | `send` rejects `new TimeoutError(...)` | `{status:'INCONCLUSIVE'}` |
| **INCONCLUSIVE (NO DATA / Elm327Error) — §1** | `send` rejects `new Elm327Error('ELM327: NO DATA (no response from ECU)')` | `{status:'INCONCLUSIVE'}`, and the sweep **continues** (does not abort) |
| **cooperative abort** (keep the scanner's intent) | `signal.aborted` midway | returns codes-so-far, does not throw |
> Verify the real signature of `TimeoutError` (`core/exceptions/timeout_error.ts`) and of `DiscoveredCode.create` before fixing the literals. `UDSNegativeResponseError(service, nrc)`: the `errorCode` is the 2nd arg (NRC).

### `services/discovery_runner.test.ts` (UPDATED)
- Line 45: `toHaveBeenCalledWith(fakeSession.handler)` -> `fakeSession.connector`.
- Docblock lines 5-6: `UdsDidScanner(session.handler)` -> `session.connector`.
- Title of the `it` (line 39): `UdsDidScanner(handler)` -> `UdsDidScanner(connector)`.
- The rest (automocks, discover, onProgress) intact.

## §5. NFRs and limits
- Zero new deps. `MapDidCodec`/`did_codec.ts` and `readDataByIdentifier` are not touched (they keep serving the VAG semantic reads). The SQLite schema and the shape of `DiscoveredCode` do not change. `IDeviceConnector.send(Buffer): Promise<Buffer>` already used by `ObdPidScanner` (same contract).

## §6. CA -> evidence
- CA1/CA2/CA3 -> new `uds_did_scanner.test.ts` (table §4).
- CA4 -> full mobile suite green (baseline 534) + updated `discovery_runner.test.ts` + clean `tsc --noEmit`.
- CA5 -> **user manual** (real car): "Iniciar descubrimiento" sweeps the range without aborting. Do NOT mark `[x]` without that verification (§32).
