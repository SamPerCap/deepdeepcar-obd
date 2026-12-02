# SPEC 0045 — Robust ELM327 parser: multi-frame, BLE noise, retries and property tests

Status: active (partial: AC8 pending manual verification) · Estimated effort: M (1 day) · Depends on: 0044 (traces as seeds), 0054 (logging)

## Context

`infrastructure/ble/elm327_codec.ts:decodeElm327ToUds` treats every response as **a single frame**: it strips spaces/CR and concatenates. A multi-line ISO-TP response (`014\r0:490201...\r1:...`) contains `:` and fails with "unparseable hex"; two ECUs responding get concatenated into a false payload; control bytes injected by a BLE clone break parsing. There are no retries: an isolated Vgate timeout becomes an error for the UI. 0046 (multi-line DTCs, mode 09 VIN) and the hot test need this.

## Requirements

- **RF1 Noise**: control bytes (except CR/LF), `SEARCHING...`, `BUS INIT...` and empty lines are discarded.
- **RF2 ISO-TP multi-frame**: if the first line is a 3-hex length (`014`) and the following ones carry an `N:` index, the data are concatenated in order and trimmed to the length. Missing bytes → `Elm327Error('incomplete multi-frame …')`.
- **RF3 Multiple ECUs**: `splitElm327Responses(text): Buffer[]` returns one response per line/message; `decodeElm327ToUds` returns the first (with `ATSH 7E0` only the engine responds). Consumers that need all of them (0046) use `splitElm327Responses`.
- **RF4 Errors**: ELM327 tokens (`NO DATA`, `CAN ERROR`, `?`, …) → `Elm327Error` as today. Any arbitrary input produces a Buffer or `Elm327Error`, never another type of exception.
- **RF5 Retries**: `Elm327DeviceConnector.send` retries `maxRetries` times (default 1) after `TimeoutError` or an unparseable response (not after `NO DATA` nor NRC `7F`), with a prior `drain`. Each retry is logged (`warn`, attempt, reason). It stays inside the caller's same `enqueueTransportOp` (the retry does not release the mutex).

## Acceptance criteria

- [x] AC1 (fast-check) Any 1-7 byte payload, formatted with random spaces/CR/`SEARCHING...`/control characters, decodes the same.
- [x] AC2 (fast-check) Any 7-80 byte payload formatted as ELM327 multi-frame (with/without spaces) is reassembled the same.
- [x] AC3 (fast-check) Any arbitrary string → Buffer or `Elm327Error`.
- [x] AC4 Truncated multi-frame → `Elm327Error`.
- [x] AC5 Two ECUs (`4100BE3EB813\r4100983B8011\r>`) → `splitElm327Responses` returns 2; `decode` the first.
- [x] AC6 All the rx of the 0044 demo trace decode or throw `Elm327Error` (seeds).
- [x] AC7 Timeout + good response → `send` returns the good one after 1 retry and logs; `NO DATA` is not retried; once retries are exhausted the last error is rethrown.
- [ ] AC8 Test with the real Vgate and a clone — **manual user verification**.

## Affected files

`infrastructure/ble/elm327_codec.ts`, `infrastructure/ble/elm327_device_connector.ts`, tests `elm327_codec.property.test.ts`, `elm327_device_connector.retry.test.ts`. Dev dependency `fast-check`.

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 9 · Scope 8 → **8.8/10 PASS**

## Closing notes (2026-11-28)

`splitElm327Responses` replaces the strip+concatenate; the persistent `OK` echo after the 0037 resync becomes a final (non-retryable) error so as not to multiply writes. The retry happens inside `connector.send`, so it stays under the caller's same `enqueueTransportOp`; worst-case latency: 2 × `writeTimeoutMs` (6 s). Unverified: behavior with real ELM327 clones (AC8).
