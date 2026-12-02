# Architecture Contract — SPEC 0037: Robust ELM327 reconnection (resync/drain)

**Architect**: orchestrator (Opus 4.8), context-pack loaded 2026-07-29.
**Bug** (hardware 2026-07-26): after reconnecting, `ELM327: unparseable hex response "OK >"`. Leftover ELM327 output from the previous session (buffered in the device/UART) arrives as the first notify after reconnecting and **misaligns** `writeAndRead` (coupled write+read, one frame per operation). Each command reads the response of the previous one; the offset reaches the first data `send` (`10 03` of `openSession`), which reads an `"OK"` from an `ATSH` -> `decodeElm327ToUds("OK")` throws.

**Why a mere "re-send" is NOT enough** (Architect analysis): re-sending the data command on receiving "OK" consumes the "OK" but leaves the REAL response buffered -> it perpetuates the shift to the next command. The correct fix is to **drain the leftover frame** (not to re-read blindly). Hence the two-front design.

---

## §0. Call-site grep (rule §35/§36 — mandatory)

Touched symbols and consumers in `src/`:

1. **`BleBytePipe` (interface)** += `drain(quietMs, maxMs): Promise<void>`. Implementers/mocks:
   - `infrastructure/ble/react_native_ble_byte_pipe.ts` (real impl) — **IMPLEMENTS `drain`**.
   - `infrastructure/ble/elm327_over_react_native.test.ts:20-25` `buildMockPipe()` — the mock is `{ open, close, isOpen, writeAndRead } as unknown as BleBytePipe`. `connect()`/`send()` now call `pipe.drain(...)` => **the mock MUST add `drain: jest.fn().mockResolvedValue(undefined)`** or `connect()` blows up (undefined is not a function). (The `as unknown` cast hides the type error; the failure would be runtime.)
2. **`Elm327ConnectorOptions` / `DEFAULT_ELM327_OPTIONS`** += `drainQuietMs`/`drainMaxMs`. Constructors of `Elm327DeviceConnector`:
   - `infrastructure/ble/vgate_stack.ts:31` `new Elm327DeviceConnector(pipe)` (uses DEFAULT) — unchanged (fields with default).
   - `infrastructure/ble/elm327_over_react_native.test.ts:44,73` `new Elm327DeviceConnector(pipe)` (DEFAULT) — no construction changes; only the mock pipe gains `drain`.
3. **`elm327_codec.ts`** += `isStatusEcho(text)`. New consumer: `send()`. Tests: `elm327_codec.test.ts` (unit).
4. `services/connection_session.ts` / `hooks/useConnection.ts` — use `createVgateStack`/`connector.connect`; they do NOT touch the signature; unchanged (drain is internal to connect).

**Out of scope**: `MapDidCodec`, `UDSHandler`, `raw_read_codec`, discovery — intact. Zero new deps. `ReactNativeBleBytePipeOptions` does not change (the drain timings travel as `drain()` args, from the connector options).

---

## §1. Two-front design

### Front A — drain in `connect()` (RF1, root)
After `pipe.open(address)` and BEFORE the init sequence, the connector drains the leftover output: `await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs)`. That way the first real `writeAndRead` (ATZ) reads its OWN response, without shift.

### Front B — resync backstop in `send()` (RF3, bounded)
If a data `send` nevertheless receives a bare AT status echo (`"OK"`) instead of hex, it is a recoverable desync: **drain once** (clean the extra buffered frame) and **re-issue the command ONCE**. If the 2nd response is still not hex -> `decodeElm327ToUds` throws (bounded, no loop -> CA3). It does NOT apply to `runAtCommand` (there "OK" is the normal response).

### RF2 — clean close
`ReactNativeBleBytePipe.close()` ALREADY removes subscriptions (notify+disconnect), cancels the connection, clears `pendingChunk` and resets flags/refs (lines 122-138); the connector's `disconnect()` sets `connected=false`. **It is already clean** — RF2 = verify + cover with the cycle test (CA2); `drain` uses `pendingChunk`, which `close()` already clears. No production change unless the cycle test reveals a leak.

---

## §2. `core/interfaces/ble_byte_pipe.ts` (MODIFIED)
Add to the interface:
```ts
/**
 * Discards any buffered/incoming bytes until the channel is silent for
 * `quietMs` ms, or until `maxMs` ms total (whichever comes first).
 * Never throws. No-op if not open. Clears leftover ELM327 output
 * on (re)connect to avoid response desync (SPEC 0037).
 */
drain(quietMs: number, maxMs: number): Promise<void>;
```

## §3. `infrastructure/ble/react_native_ble_byte_pipe.ts` (MODIFIED)
Implement `drain`:
```ts
async drain(quietMs: number, maxMs: number): Promise<void> {
  if (!this.openFlag) return;
  await new Promise<void>((resolve) => {
    let quiet: ReturnType<typeof setTimeout>;
    const finish = (): void => {
      clearTimeout(quiet);
      clearTimeout(hardCap);
      this.pendingChunk = undefined;
      resolve();
    };
    const hardCap = setTimeout(finish, maxMs);
    const armQuiet = (): void => { quiet = setTimeout(finish, quietMs); };
    this.pendingChunk = () => { clearTimeout(quiet); armQuiet(); }; // each discarded chunk restarts the silence window
    armQuiet();
  });
}
```
- Discards chunks (does not accumulate, does not resolve with data). No initial silence: resolves after `quietMs` without chunks, or the `maxMs` cap. Idempotent with respect to `writeAndRead` (uses the same `pendingChunk` slot, which ends up clean when finished).

## §4. `infrastructure/ble/elm327_codec.ts` (MODIFIED)
Add a pure helper:
```ts
/**
 * True if `text` is a bare AT status echo ("OK") without a hex payload — a
 * leftover status line, not data (SPEC 0037). Reuses the prompt/noise/space
 * stripping; does NOT treat error tokens (the codec already sees those).
 */
export function isStatusEcho(text: string): boolean {
  const promptIndex = text.toUpperCase().indexOf(ELM327_PROMPT);
  const body = (promptIndex >= 0 ? text.slice(0, promptIndex) : text)
    .toUpperCase().replace(/[\r\n \t]/g, '');
  return body === 'OK';
}
```
- Only `"OK"` triggers resync (narrow, so as not to mask real errors — CA3). `"5003"`, `"7F2231"`, `""`, `"CAN ERROR"` -> false.

## §5. `infrastructure/ble/elm327_device_connector.ts` (MODIFIED)
- `Elm327ConnectorOptions` += `drainQuietMs: number; drainMaxMs: number;`. `DEFAULT_ELM327_OPTIONS` += `drainQuietMs: 60, drainMaxMs: 500`.
- Import `isStatusEcho` from `elm327_codec`.
- `connect()`:
```ts
async connect(address: string): Promise<void> {
  await this.pipe.open(address);
  await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // RF1: clears leftover from the previous session
  for (const cmd of this.options.initSequence) {
    await this.runAtCommand(cmd);
  }
  await this.runAtCommand('ATSH' + this.options.header);
  this.connected = true;
}
```
- `send()` (RF3 backstop, bounded to 1 retry):
```ts
async send(data: Buffer): Promise<Buffer> {
  if (!this.connected) {
    throw new ConnectionError('Elm327DeviceConnector.send() called before connect().');
  }
  const requestLine = Buffer.from(encodeUdsToElm327(data), 'ascii');
  let raw = await this.pipe.writeAndRead(requestLine);
  if (isStatusEcho(raw.toString('ascii'))) {
    await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs);
    raw = await this.pipe.writeAndRead(requestLine); // re-issues ONCE
  }
  return decodeElm327ToUds(raw.toString('ascii')); // still non-hex -> throws (CA3)
}
```
- `runAtCommand`, `disconnect`, `isConnected` UNCHANGED.

## §6. Tests (Tests writes them; Dev does NOT)

### `elm327_codec.test.ts` (ADD `isStatusEcho` unit)
- `"OK\r>"`->true; `"OK"`->true; `"5003\r>"`->false; `"7F 22 31\r>"`->false; `""`->false; `"CAN ERROR\r>"`->false; `"62 00 93 18\r>"`->false.

### `react_native_ble_byte_pipe.test.ts` (ADD `drain()` describe)
Uses the `openedPipe()`/`emitNotify` harness + **fake timers** (like the writeAndRead timeout tests). Cases:
- **discards and resolves on going silent**: `open` -> `emitNotify(Buffer.from('OK\r>'))` during the drain -> `advanceTimersByTime(quietMs)` -> `drain()` resolves; a later `writeAndRead` does NOT see the "OK" (reads only its own response emitted afterwards).
- **`maxMs` cap**: continuous chunks (repeated emitNotify before each quiet) -> resolves at `maxMs` without hanging.
- **no-op if not open**: `drain()` on an unopened pipe resolves without touching anything.

### `elm327_over_react_native.test.ts` (UPDATE mock + ADD cases)
- `buildMockPipe()` += `drain: jest.fn().mockResolvedValue(undefined)` (and return it). The 2 existing tests stay green (drain does not consume `writeAndRead`; the `mock.calls[0..8]` indices do not change).
- **CA1 (reconnect desync)**: `writeAndRead` mock returns a clean sequence (init + `10 03`->`50 03` + read); `drain` mock resolves. Assert: `connect()` + `openSession('extended')` (via UDSHandler or the connector per the existing test pattern) **does NOT throw**, and `connect()` called `pipe.drain` before the first init `writeAndRead` (verify order with `mock.invocationCallOrder` or a counter).
- **RF3 (status-echo in send)**: first `connect()` with 7 init `writeAndRead` = `'OK\r>'` (calls 0-6); then for `send`: call 7->`Buffer.from('OK\r>')`, call 8->`Buffer.from('50 03\r>')`. Assert `connector.send(Buffer.from([0x10,0x03]))` resolves to `Buffer.from([0x50,0x03])`; there were 2 `writeAndRead` DURING the send (calls 7 and 8, total 9); and `drain` was called 2 times in total (1 in `connect` + 1 in the send resync) — capture the `drain` count before `send` (=1) and check that it rises to 2 after `send`. Do NOT assume a bare "drain called 1 time" (connect already calls it).
- **CA3 (persistent non-hex)**: `connect()` (7 OK) and then `send`: call 7 and call 8 both `Buffer.from('OK\r>')`; assert `connector.send(Buffer.from([0x10,0x03]))` **rejects** (Elm327Error unparseable) after exactly 2 `writeAndRead` during the send (1 retry, no loop).
- **CA2 (connect->disconnect->connect cycle)**: over the same connector/mock pipe, `connect` -> `disconnect` (assert `pipe.close` called, `isConnected()` false) -> `connect` again works the same (drain called in both connects).

> Verify the exact pattern of the existing test for invoking openSession/read (it uses a `UDSHandler` built on the connector, or the connector directly). Reuse `buildMockPipe`.

## §7. CA -> evidence
- CA1 -> reconnect desync test (`elm327_over_react_native.test.ts`).
- CA2 -> connect/disconnect/connect cycle test.
- CA3 -> persistent non-hex test (2 writeAndRead, rejects, no loop).
- CA4 -> full mobile suite green (baseline 543) + `tsc --noEmit` EXIT 0.
- CA5 -> **user manual** (real car): disconnecting and reconnecting to the Vgate works without restarting app/adapter, with the "Conexión correcta" (Connection successful) pop-up. Do NOT mark `[x]` without that verification (§32).
