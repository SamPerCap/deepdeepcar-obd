# SPEC 0055 — Migración Expo 49 / RN 0.72 → Expo 52+ (plataforma)

**Origen:** auditoría 2026-11-29, P1-21 (bloque G). **Esfuerzo Estimado:** L (2-4 días, por saltos; partir en 0055a/b/c al empezar).
**Estado:** backlog. Se dejó fuera del bloque G por coste/riesgo (ver «Por qué no se hizo en el bloque G»).

## Contexto

DeepDeepCar es un APK de uso personal instalado a mano (nunca Google Play). Hoy: Expo 49, RN 0.72,
Gradle 8.0.1 (JDK 17), `react-native-ble-plx` 2.0.3, `expo-notifications` 0.20, `expo-sqlite` 11
(API legado `openDatabase`), Jest con `jest-expo` 49 y `@testing-library/react-native` 12.

Lo que justifica migrar **sin** Play Store:
- Android 15/16: comportamiento edge-to-edge forzado (API 35 target) no aplica mientras targetSdk siga en 33/34,
  pero Expo 49 ya no recibe parches de seguridad ni correcciones de crash en dispositivos nuevos.
- ble-plx 3.x corrige desconexiones y el manejo de permisos de Android 12+; 2.x no se mantiene.
- Hermes / RN 0.74+ mejoran rendimiento y memoria (útil en telemetría en vivo).

Lo que **no** justifica (fuera de alcance, solo Play): targetSdk exigido por la tienda, keystore de subida,
ficha y políticas.

## Por qué no se hizo en el bloque G

Salto de 3 SDKs mayores (49→50→51→52) con cambios de ruptura encadenados: `expo-sqlite` pasa a la API
nueva (`openDatabaseAsync`, reescribe `db/database.ts` y todos los repositorios + sus mocks), ble-plx 3.x
(cambia firma de `BleManager`/errores), New Architecture opcional en 52, Gradle 8.x/AGP nuevos,
`jest-expo` y RNTL 12→13. Riesgo alto de romper BLE sin hardware para verificarlo en esta sesión.

## Plan por saltos (cada salto = build + tests verdes + APK instalado y probado con el iCar Pro)

1. **49 → 50**: `npx expo install expo@^50 --fix`; RN 0.73; revisar `jest-expo`; `build-apk.ps1 -Prebuild`.
2. **50 → 51**: RN 0.74; `expo-sqlite` → `expo-sqlite/legacy` como paso intermedio (sin reescribir repos).
3. **51 → 52**: RN 0.76; ble-plx 3.x (adaptar `react_native_ble_byte_pipe.ts`, `ble_scanner`); New Architecture
   desactivada (`newArchEnabled: false`) hasta comprobar ble-plx con ella.
4. **sqlite nuevo**: migrar de `expo-sqlite/legacy` a la API async (SPEC propia si crece).

Mantener `plugins/with_android_permissions.js` (P1-23): comprobar tras cada salto el manifest fusionado
(`android/app/build/intermediates/merged_manifests/release/AndroidManifest.xml`).

## Criterios de aceptación

- [ ] `.\scripts\check.ps1` y `npm run lint` en verde tras cada salto.
- [ ] `.\scripts\build-apk.ps1 -Prebuild` genera el APK en cada salto.
- [ ] Manifest fusionado con los mismos permisos que hoy (P1-23).
- [ ] **Verificación manual del usuario**: conectar al iCar Pro, discovery, telemetría en vivo y alertas en
      un móvil Android 13+ con el APK de cada salto.

## Archivos afectados (estimado, diffear al empezar)

`packages/mobile/package.json`, `package-lock.json`, `app.json`, `jest.config.js`, `babel.config.js`,
`src/db/**`, `src/infrastructure/ble/react_native_ble_byte_pipe.ts`, `src/services/ble_scanner.ts`,
`scripts/_common.ps1` (si cambia JDK/Gradle).
