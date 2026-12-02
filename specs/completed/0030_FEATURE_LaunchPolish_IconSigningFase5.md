# SPEC: Launch polish — icon with real transparency + production signing (Phase 5)

## Objective
Close the last two packaging items of the roadmap (`ANDROID_MOBILE_ROADMAP.md`, Phase 5): replace the app icon (currently with broken transparency in the corners) with one that has a real alpha channel, and resolve the production signing of the APK (currently signed with the debug keystore).

## Problem/Context
The native build already works (`expo prebuild` + `gradlew assembleDebug`/`assembleRelease`, both verified locally, release APK generated and delivered to the user). Two purely packaging items remain, not functionality:

- **Icon**: commit `00527ff` ("Wire up the app icon") documents that the source PNG (`docs/design/icons/app_icon.png`, copied as-is to `packages/mobile/assets/icons/icon.png`, ~1.14MB) is RGB colorType 2 with the transparency "checkerboard" pattern **baked in as opaque pixels**, not as real alpha — the corners of the icon show that pattern instead of true transparency. Confirmed: there is no image-processing tool (`sharp`/`jimp`/ImageMagick) available in this environment/project to reprocess the asset mechanically, and "guessing" which pixels should be transparent from an already-flattened PNG is not reliable — a new source asset with a real alpha channel is needed, exported correctly from the original design tool.
- **Signing**: `android/app/build.gradle` confirms that `buildTypes.release.signingConfig` still points to `signingConfigs.debug` (debug keystore, default `android`/`androiddebugkey` passwords) — valid for personal sideloading, but it is a pending conscious decision if distribution ever goes beyond that (Play Store, third-party distribution, consistently signed updates across builds).

## Scope reconciliation (two user decisions, not two pure code tasks)
This SPEC has a different structure from the previous ones: each FR depends on an input or decision from the user that an agent cannot fabricate. It is documented explicitly this way instead of pretending it is 100% orchestratable without intervention.

- **D1 — Icon**: requires the user to supply a new source PNG with a real alpha channel (exported from the original design tool, not the currently flattened file). Once supplied, FR1 below is mechanical and orchestratable.
- **D2 — Production signing**: requires the user to decide whether (a) to stay with debug signing indefinitely (personal sideloading, no changes), or (b) to get a real release keystore. If (b), FR2 is generating it (`keytool`) and wiring it up — also mechanical once decided.

## Functional Requirements
- [x] FR1 (gated by D1) — **resolved by decision, no code change**: the user confirmed (2026-07-22) that they do not have a source PNG with real alpha, and visually verified the current icon on the real launcher: no perceptible checkerboard pattern in the corners. It is decided not to touch `icon.png`. It remains a cosmetic improvement deferred with no date (see `ANDROID_MOBILE_ROADMAP.md` Phase 5).
- [x] FR2 (gated by D2) — **resolved by decision**: the user chose to stay with debug signing indefinitely (personal sideloading). No release keystore is generated; no changes to `build.gradle`/`gradle.properties`.
- [x] FR3: `specs/ANDROID_MOBILE_ROADMAP.md` updated — Phase 5 marked as **CLOSED (2026-07-22)**, documenting both decisions explicitly as a conscious choice, not as pending items.

## Non-Functional Requirements
- The production keystore (if generated) and its passwords are NEVER committed to the repository — it is a secret, lives outside git (the user's password manager or secure local storage), with only its path/alias referenced from `gradle.properties` via environment variables or an explicitly gitignored local `keystore.properties`.
- No change in this SPEC may break the already verified build (`expo prebuild` + `gradlew assembleDebug`/`assembleRelease` must keep producing an installable APK after these changes).

## Acceptance Criteria
- [x] AC1 (D1): **Manual verification by the user, confirmed 2026-07-22** — icon reviewed on the real launcher, clean corners, no perceptible checkerboard pattern. The APK was not regenerated (no asset change, nothing to regenerate).
- [x] AC2 (D2): User opted to stay on debug signing — documented explicitly in the roadmap (Phase 5), no pending AC.
- [x] AC3: N/A — no production keystore was generated in this cycle (D2 = debug signing), so there is no sensitive material that could have been committed.
- [x] AC4: N/A — there were no code/config changes in `packages/mobile` or `android/` in this cycle; the previously verified build (Phase 5, roadmap) is unaffected.

## Architectural Constraints
- Does not affect any app logic — purely packaging/assets/build-configuration changes.
- The production keystore file, if generated, is treated as an environment secret, never as a versioned artifact.

## Affected Files (actual)
- `specs/ANDROID_MOBILE_ROADMAP.md` (MODIFIED — Phase 5 closure, both decisions documented)
- `specs/completed/0030_FEATURE_LaunchPolish_IconSigningFase5.md` (this file, moved from `backlog/`)
- No file in `packages/mobile` touched — FR1/FR2 were resolved by user decision, not by code change (see Retrospective).

## Dependencies / order
- Does not depend on any code SPEC (0028/0029) — it is packaging, orthogonal to functionality.
- Blocked by the user's decisions D1/D2 — not orchestratable "blind": before `/orchestrate-feature` on this SPEC, resolve D1 (supply the asset) and D2 (decide signing) in a prior conversation.

## Estimated Effort
- [X] S (hours), conditional on D1/D2 being already resolved before starting — if they are not, the real "effort" is the decision conversation, not the code.

## prompt-score calibration notes (self-assessment)
- Clarity 8 (clear objective, although it depends on external decisions — declared explicitly, not hidden) · Specificity 8 (exact commands, exact paths, exact verification criterion for the icon) · Context 9 (verified: exact content of the commit that left the icon broken, exact state of the current signing) · Actionability 6 (the weakest point: two FRs are genuinely blocked by inputs the agent cannot generate — this is honest, not a SPEC failure, but it reduces immediate actionability) · Scope 8 (well-bounded S, two concrete pending items, nothing else). **Score ≈ 7.8/10 → PASSES**, with the explicit caveat that FR1/FR2 require D1/D2 to be resolved before orchestrating — it is not a "ready to run" SPEC like the others in the backlog, it is the only one that needs a prior conversation.

## Retrospective
This SPEC was not orchestrated with the 5 agents — the SPEC itself flagged itself as "not orchestratable blind" (Dependencies/order) because FR1/FR2 depended on decisions D1/D2 that only the user can make. The actual cycle was:
1. `/orchestrate-feature 0030` first triggered Step -1 (sanity check) and the reading of the SPEC, which confirmed the explicit gate.
2. D1/D2 were resolved in direct conversation with the user (`AskUserQuestion`), including an intermediate clarification from the user about which icon/surface the asset covers (answered by checking `app.json`) and a direct visual verification of the icon on the real launcher (the user confirmed the checkerboard pattern is not noticeable).
3. With both decisions resolved — and neither implying a code change — there was no architecture/tests/dev/review to orchestrate; only FR3 (documentation) remained, done directly without sub-agents.
**Lesson for the process**: when a SPEC explicitly declares a user-decision gate and both decisions resolve to a code no-op, the orchestrator must recognize that the 5-agent cycle does not apply at all — forcing it would have been pure noise (Architect/Tests/Dev/Review with no code surface to touch). This pattern (a "decision" SPEC that closes without touching code) is different from the one already documented in `docs/LESSONS.md §8` (partial spike that does orchestrate the deterministic core); here there is no deterministic core at all once the decision is made.
