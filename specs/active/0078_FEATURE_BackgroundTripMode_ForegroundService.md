# SPEC 0078 — Background trip mode (Android foreground service)

Status: active 2026-12-08 (implemented; AC9 pending: real-commute verification with the screen off) · Estimated effort: M (about 1 day) · Depends on: 0069 (trip logger), 0071 (background DID sweep, transport priorities), 0064 (bundle v3)
Validation: /prompt-score 8/10 (clarity 9, specificity 9, context 9, actionability 8, scope 7), 2026-12-08.

## Objective

The user records whole commutes to analyse consumption and refuelling later. Today a trip only keeps recording while the app is visible with the screen on. Car bundle 2026-12-08 (recording 21) shows what happens otherwise. Trip 1 started at 13:43:54. Between 13:44:05 and 13:47:17 there is a 192 s hole while the car was driving. The throughput window across that hole covers 215 s with 121 requests, but the bus was busy for only 11.5 s. The trace stops at 13:48:39 with no disconnect and `closes: 0`. The next log row is a cold start at 19:17. Two trips of about 30 min each ended up as about 80 s of usable driving data.

**Root cause.** This is not a polling pause in the screens. `TripLogger` is app-level and does not use `usePollingActive`. The cause is React Native's timer engine. `ReactAndroid/.../modules/core/JavaTimerManager.java:onHostPause` removes the Choreographer frame callback that fires JS timers when the activity pauses, unless `HeadlessJsTaskContext.hasActiveTasks()`. So once the app is backgrounded or the screen goes off, every `setTimeout` stops: the logger's `sleep()` and the supervisor's back-off both freeze. BLE notifications are native events, so they still resolve the read in flight. That explains why a few requests slip through the hole and why nothing progresses. Nothing keeps the process alive either, so Android later kills it. `useKeepAwakeWhile(trip active)` (App.tsx) only keeps the screen on while the activity is visible. It cannot help once the user locks the phone or switches to another app such as navigation.

**Goal.** While a trip is logging, an Android foreground service with a persistent notification runs a Headless JS task that lasts as long as the trip. JS timers keep firing and the process keeps a partial wake lock and foreground priority. Polling and recording continue with the app in the background or the screen off. The service ends when the trip ends, whatever the reason.

## Design decisions

- **Library: `react-native-background-actions`, pinned to `4.0.1`** (MIT, July 2024, peer `react-native >=0.47`). Its `RNBackgroundActionsTask` extends RN's `HeadlessJsTaskService`, which is the exact mechanism `JavaTimerManager` checks. It holds a partial wake lock (`acquireWakeLockNow`) and runs the task with timeout 0 and `allowedInForeground = true`. It is a single small Java file with no Gradle repository tweaks. 4.2.0 (2026-12-01) is newer than the two-week rule allows, and nothing needed was added after 4.0.1.
  - Rejected: `@notifee/react-native`, which is heavier (full notification stack next to `expo-notifications`, local maven repo), when only the service is needed. Also rejected: a hand-written Kotlin service through a config plugin, which means native code with no Jest coverage, maintained across `prebuild --clean`.
- **The service lives exactly as long as the trip.** The headless task is `() => logger.finished` (made non-rejecting). When the trip ends (`user`, `idle`, `error`), the task resolves and the library stops the service. The service never starts without a trip, so connecting alone does not poll in the background. Screens keep `usePollingActive`, and the trip logger stays the only background poller.
- **Started only from `startTrip`**, which always comes from a user tap with the app in the foreground. That satisfies Android 12+'s ban on starting a foreground service from the background. A BLE reconnect keeps the same trip id (0069), so the service is never restarted in the background.
- **Never blocks the trip.** If the service fails to start (native error, missing module in a test build), the error is logged and recorded as a trip event, and the trip continues in foreground-only mode as today.
- **Port + adapter** (Clean Architecture, DI for tests): `core/interfaces/foreground_runner.ts:ForegroundRunner` (`start(options, task)`, `update(text)`, `stop()`, `isRunning()`). The production adapter is `infrastructure/foreground/background_actions_runner.ts`, the only file that imports the library. Jest mocks the library once in `jest.setup.ts`.
- **Manifest:** `foregroundServiceType="connectedDevice"` (BLE adapter) is declared now, even though Expo 49 targets SDK 33 where the type is not enforced, so SPEC 0055 (targetSdk 34) does not break it silently. `connectedDevice` needs `BLUETOOTH_CONNECT`, which is already granted for the connection.

## Requirements

- **RF1 — Foreground runner port and adapter.** `ForegroundRunner` as above. The adapter maps `start` to `BackgroundService.start(task, { taskName: 'ddc-trip', taskTitle, taskDesc, taskIcon: { name: 'ic_launcher', type: 'mipmap' }, color: <accent token> })`, `update` to `updateNotification({ taskDesc })` (ignored if not running), and `stop` to `BackgroundService.stop()`. It wraps the task so it never rejects, because the library only calls `stop()` on fulfilment.
- **RF2 — Trip lifecycle wiring** (`services/trip_foreground.ts`). After `TripLogger.start` succeeds in `trip_service.ts:startLogger`, `startTripForeground(finished, deps)` starts the service with the trip's `finished` promise as the task. The call is not awaited, so a native start that never answers cannot leave the start button busy; it still runs from the tap, with the app in the foreground. When `finished` settles, the service is stopped, and it stays idempotent if the library already stopped it. A second start while running is ignored. Every path logs once (`trip_foreground`: `service started` / `service stopped {reason}` / `service unavailable {error}`). `fgs_start` and `fgs_error` also appear as trip events in the trip file. `fgs_stop` is a log row only: the service stops after the trip file is written, and the file already ends with its own `stop` event.
- **RF3 — Notification content.** Title «DeepDeepCar · viaje en curso». The text comes from a pure formatter in `lib/trip_notification.ts:tripNotificationText(status, now)`: `«<min> min · <samples> lecturas · <sps> lect/s»` (es-ES thousands separator, with `sps` falling back to `rps` and «—» when unknown), and «Reconectando el adaptador…» while there is no session. It updates from the logger's `onStatus` at most once every 15 s (`NOTIFICATION_EVERY_MS`), plus immediately when the session is lost or regained. Tapping the notification opens the app (launcher intent, no deep link). There is no action button.
- **RF4 — Clean close and reopen.**
  - Trip end by any reason (stop button, idle auto-stop, logger error) → trip file written → service stopped → notification gone. The BLE session is not closed by the trip end.
  - App reopened (notification tap or launcher) while a trip runs in the background → same process, same logger. The En vivo trip card shows the live status with no restart and no second trip.
  - App swiped from recents while a trip runs → the service keeps the process, and the trip continues until stopped from the reopened app or by idle auto-stop (manual verification).
  - Process killed anyway (OEM killer, crash) → unchanged 0069 behaviour: the trip stays open and is closed as `interrupted` by `purgeTrips` at the next `startTrip`. No new housekeeping call-site (§36).
- **RF5 — Observability.** `services/app_startup.ts` logs one row per `AppState` transition (tag `app_state`, `{ from, to }`). It is the existing listener, extended, with no second subscription. `subscribeTripEvents` also emits a trip event `app_state { state }`, so the trip file shows when the user left and came back. The hole in bundle 2026-12-08 had no such marker.
- **RF6 — Manifest** (`plugins/with_android_permissions.js`). The plugin adds `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_CONNECTED_DEVICE` and `WAKE_LOCK`, and declares `<service android:name="com.asterinet.react.bgactions.RNBackgroundActionsTask" android:foregroundServiceType="connectedDevice" android:exported="false">` under `<application>`. The library's own declaration has no `exported` attribute, so the manifest merge needs no `tools:replace`. The comment block lists why each permission exists, as for the others.
- **RF7 — Unchanged behaviour stays unchanged.** Screen polling (`usePollingActive`), `TripKeepAwake`, driving restrictions, the transport priorities and the background DID sweep (still yielding to the trip, 0071) do not change. Their timers simply keep running in the background while the service is up. That is intended and documented in the map.

## Out of scope

- Auto-start of a trip on connect or ignition on, and auto-connect in the background.
- A «Detener» action in the notification.
- Asking for a battery-optimisation exemption, and per-OEM killers (Xiaomi, Huawei, Samsung adaptive battery). If manual verification shows kills, that becomes a follow-up SPEC.
- Background polling without a trip, and the targetSdk 34 upgrade (0055).

## Acceptance criteria

1. [x] **AC1** `trip_foreground` (fake runner, virtual clock): it starts once per trip with the trip's task and stops when `finished` resolves for each of `user` / `idle` / `error` and when it rejects. A start failure leaves the trip running and records `fgs_error` plus one warn log (the trip-end reason does not change the promise, so `user`/`idle`/`error` are one path in the code). A double start is ignored. Notification updates are throttled to one per 15 s, plus immediately on session lost or regained.
2. [x] **AC2** `tripNotificationText`: minutes, thousands separator, `sps`→`rps`→«—» fallback and the reconnecting text. Oracles are computed in the test, not hand-written (§14).
3. [x] **AC3** `background_actions_runner`: the task passed to the library never rejects. `update` without a running service is a no-op. Options carry `taskName`, `taskTitle` and the icon.
4. [x] **AC4** `trip_service`: `startTrip` starts the foreground runner after the logger started. A refused start (no connection, no discovery, already running) never starts it. All existing trip tests stay green.
5. [x] **AC5** `app_startup`: one `app_state` log per transition with `{ from, to }`, and the existing flush on non-active is kept. The trip file gets `app_state` events.
6. [x] **AC6** Plugin test (`config/android_permissions_plugin.test.ts`): the three new permissions are present, and the service element has `foregroundServiceType="connectedDevice"`. Existing permission and removal assertions still pass.
7. [x] **AC7** `.\scripts\check.ps1` green (80 % coverage). `/code-review` of the IO wiring (§12): the service is stopped on every trip-end path, there are no leftover listeners or timers, and `finished` cannot reject into the library.
8. [x] **AC8** `.\scripts\build-apk.ps1 -Prebuild` produces a release APK. The merged manifest (`packages/mobile/android/app/build/intermediates/merged_manifests/...`) contains the service with `connectedDevice` and the three permissions.
9. [ ] **AC9 — manual user verification** on a real commute with a trip started:
   - (a) screen locked for 10 min or more, and (b) another app (navigation) in front for 10 min or more. In both cases the trip file and recording have no gap over 5 s in fast-tier samples, and the bundle shows `app_state` rows around those intervals.
   - The notification is visible during the trip and disappears after «Detener» and after idle auto-stop.
   - Reopening the app shows the same running trip.

## Scope reconciliation (§8)

Deterministic and implemented headless: RF1-RF7, AC1-AC8. Hardware and runtime: AC9 only (needs the car and the phone). Until AC9 is confirmed, the SPEC stays in `active/` after implementation.

## Affected files

- New: `core/interfaces/foreground_runner.ts`, `infrastructure/foreground/background_actions_runner.ts` (+ test), `services/trip_foreground.ts` (+ test), `lib/trip_notification.ts` (+ test).
- Changed: `services/trip_service.ts` (+ test), `services/app_startup.ts` (+ test), `plugins/with_android_permissions.js`, `config/android_permissions_plugin.test.ts`, `jest.setup.ts` (library mock), `packages/mobile/package.json` + `package-lock.json` (`react-native-background-actions@4.0.1` exact).
- Docs: `.claude/PROJECT_MAP.md` (routing rows «Trip logging», «Android manifest/permissions», a new row «Background trip (foreground service)», the invariant on screen polling vs background, and a decision entry); `docs/index.html` one row in the 0069 table; `PROJECT_METADATA.json`.

## Closing notes

Implemented 2026-12-08 as specified, with three deviations recorded above: the service start is not awaited, `fgs_stop` is a log row only, and no `tools:replace` is needed.

- AC1-AC7 are verified by tests. Their steps were run one by one because the agent session could not launch `check.ps1`: `npm run type-check` and `npm run lint` passed, and the full mobile Jest run gave 219 suites and 2,861 tests green, with coverage of 91.62 % statements, 86.6 % branches and 93.39 % lines.
- AC8 done 2026-12-08: the release APK `DeepDeepCar-0.1.0-3701c84-release.apk` built after two fixes (`3701c84`: compileSdk 34, which background-actions 4.0.1 needs; `90cb916`: the build scripts no longer abort on native stderr). `aapt dump xmltree` on the APK shows the service with `foregroundServiceType` connectedDevice (0x10) and the three permissions. Trip `ddc-trip-2` (2026-12-09) kept sampling at the same rate during 57 s in the background (no fast-tier gap over 7 s).
- AC9 is manual user verification on a commute.
- `/code-review` of the IO wiring was done by hand:
  - The logger's `finish` runs its cleanups on every end path, which releases the `AppState` listener and `tripEmit`.
  - The library also calls its own `stop()` when the task fulfils. The adapter's `isRunning` guard makes a second native stop harmless.
  - Fixed during the review: awaiting the native start inside `startTrip`.
- Known limit: if Android restarts the service after killing the process (`START_REDELIVER_INTENT`), the headless task name is not registered in the new JS instance. RN then finishes it, and the trip stays `interrupted` as in 0069.
