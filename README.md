# DeepDeepCar

Read-only Android telemetry and diagnostics app for cars, over OBD-II/UDS through an ELM327 Bluetooth LE adapter (tested with a Vgate iCar Pro). It discovers on the phone which PIDs/DIDs the ECU supports, identifies them against a bundled offline catalog (SAE J1979 plus manufacturer-curated entries; the first one is VAG / Seat Ibiza 6F) and shows live values. No backend, no account, no data sent to any server. The app UI is in Spanish.

> **Disclaimer.** Personal project provided without warranty (see [LICENSE](LICENSE)). The app is **read-only**: it does not clear trouble codes (mode 04) or write to the ECU. Plugging any device into the OBD port is still your own responsibility. Do not handle the phone while driving. Not affiliated with any manufacturer; brand names belong to their owners.

## Requirements

- Node.js >= 20 and npm >= 10
- To build the APK: JDK 17 and the Android SDK (on Windows the scripts in `scripts/` set them up)
- An ELM327 BLE adapter. Without hardware you can use the built-in simulator (Settings)

## Quick start

```bash
npm install
npm run test:mobile     # app tests
npm run type-check
npm run lint
npm run android --workspace @deepdeepcar/mobile   # expo run:android (Expo Go is not supported: native BLE module)
```

On Windows (PowerShell): `.\scripts\check.ps1` (type-check + lint + tests) and `.\scripts\build-apk.ps1 -Prebuild` (builds the APK into `dist\`).

## Layout

- `packages/mobile` - the app (Expo / React Native, TypeScript). Clean Architecture under `src/`: `core/` (domain), `application/` (use cases), `infrastructure/` (BLE, ELM327, UDS, catalog), `screens/` and `components/` (UI).
- `packages/shared` - shared types.
- `packages/backend` - earlier server-based version; frozen, kept only as a reference for protocol logic. Not deployed.
- `specs/` - one specification per feature. `docs/` - architecture, lessons learned and screenshots.

## License

[MIT](LICENSE). Some bundled data has its own licence: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
