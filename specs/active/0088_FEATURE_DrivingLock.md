# SPEC 0088 — Driving lock: only your sensors while the car moves

Status: active (partial: AC8 pending manual verification) · Estimated effort: S (half a day) · Depends on: 0060 (co-pilot mode), 0073/0074 (driving panel, pins)

## Objective

The driving view (P1-17) only replaces the content of «En vivo»: the tab bar stays and every other screen can be opened with the car moving. The user expects a lock: while driving, only the pinned sensors and little else, no navigation. «Modo copiloto» stays the way out for a passenger.

## Requirements

- **RF1 Lock.** `components/DrivingLock.tsx` wraps `RootNavigator`. While `useDrivingRestricted()` it covers the whole app, on whatever screen it was. The navigator stays mounted underneath, so co-pilot mode or stopping returns to the same screen and work in progress is not cancelled.
- **RF2 No way around.** Covered: tabs, headers, internal links, the Android back button (consumed), the keyboard (dismissed), screen readers (navigator hidden) and `ThemedDialog` (a native `Modal` draws above the lock, so it hides and comes back).
- **RF3 Content.** Header with connection state, co-pilot toggle, up to 3 large values, a trip card reduced to start/stop and its status (`TripLogCard compact`). In-app alerts still show on top.
- **RF4 Sensors.** Large pins, then small pins (the former favourites), at most 3; without a usable pin, the first identified sensors.
- **RF5 One loop.** `usePollingActive` is false for every screen under the lock; only the driving panel polls (`{ underLock: true }`).
- **RF6 Way back.** With co-pilot on and the car moving, «En vivo» shows the toggle (lost in 0074), so it can be turned off there.

## Out of scope

- A button to lock with the car stopped. Speed thresholds (> 5 km/h in, <= 1 km/h out) and the reset on disconnect are unchanged: without a speed reading there is no lock.

## Acceptance criteria

- [x] AC1 Lock shown only while driving with co-pilot off; the navigator is not remounted.
- [x] AC2 Back button consumed while locked and released afterwards; keyboard dismissed; navigator hidden from screen readers.
- [x] AC3 `usePollingActive` false under the lock, true for the panel.
- [x] AC4 Large pins, then small pins, then identified; at most 3.
- [x] AC5 Compact trip card: start/stop and status, no modes, idle options or export.
- [x] AC6 `ThemedDialog` hidden while locked, back afterwards.
- [x] AC7 «En vivo» has the co-pilot toggle while driving with the mode on.
- [ ] AC8 On the phone (simulator scenario or real car): lock covers every screen, native headers do not respond — **manual user verification**.

Prompt-score: not run.

## Closing notes (2026-12-30)

Type-check, lint and 3172 mobile tests green. The tests check the wiring, not real touches: that native headers stay out of reach under the lock is AC8, on the phone.
