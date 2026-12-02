# ARCHITECTURE_REVIEW — DeepDeepCar

2026-11-28 · commit `868be4f`. Priorizado por coste para trabajar con IA y para llegar a "producto pulido". Base sana: capas limpias, puertos pequeños, tests junto al fuente; no se ven god-files (máx. 337 LOC, `DevicesScreen.tsx`).

### [P0] Expo SDK 49 / React Native 0.72 obsoletos
- **Dónde:** `packages/mobile/package.json`
- **Evidencia:** `expo ^49.0.0`, `react-native ^0.72.0` (2023).
- **Impacto:** Google Play exige un targetSdk reciente para publicar; las librerías nuevas (`fast-check` no, pero `expo-print`, `expo-sharing`, notificaciones, `victory-native`/Skia) apuntan a SDKs actuales. Cada feature nueva arrastra incompatibilidades.
- **Bloqueante futuro:** no se puede publicar en Play Store.
- **Arreglo:** SPEC de actualización escalonada de SDK (49→50→…→actual), con `expo-doctor` y build real del APK en cada salto. M-L.
- **Coste de no hacerlo:** puede esperar a antes de 0050 (notificaciones) o de publicar, no más.

### [P1] El escáner del mapa no indexa TypeScript
- **Dónde:** `~/.claude/skills/project-onboard/scripts/scan_project.py`
- **Evidencia:** solo detectó 4 ficheros JS de `docs/design/`.
- **Impacto:** `--refresh` y `last-diff.json` no detectan cambios en `src/`; el mapa se mantiene a mano.
- **Arreglo:** añadir soporte `.ts/.tsx` al script (global, no de este repo). S.

### [P1] Duplicado de SPEC 0043
- **Dónde:** `specs/backlog/0043_*` y `specs/completed/0043_*`.
- **Impacto:** el sanity check de SPECs (§9) da falsos positivos.
- **Arreglo:** borrar la copia de backlog tras diffearlas. S.

### [P2] SPECs 0011 y 0017 en `active/` desde hace meses
- **Arreglo:** cerrar con reconciliación de alcance o mover partes pendientes a backlog. S.

### [P2] `sensor_reader.ts` es un singleton con estado de módulo
- **Dónde:** `services/sensor_reader.ts` (`enqueueTransportOp`, `requireSession`).
- **Impacto:** las features de diagnóstico (0046-0049) también necesitan el mutex; si cada una se monta su propio acceso al `stack`, se rompe la serialización (§44).
- **Arreglo:** exponer un único punto `withTransport(session => …)` y que las features nuevas lo usen. S, al pasar por ahí en 0046.
- **Estado (2026-11-28):** `withTransport` existe desde SPEC 0046 y lo usan las features 0046+; el estado de módulo sigue.

### [P1] Bloque E de la auditoría 2026-11-29: lo que queda sin verificar o a medias
Origen: bloque E (`docs/AUDITORIA_2026-11-29.md`, P1-1/4/5/6/7/9/10), rama `claude/magical-jepsen-6e61bf`.
- **Umbrales de tensión del TSI sin medir** (P1-5): `core/constants/voltage_profiles.ts:smart_alternator` (12,2-15,0 V por máximo sostenido, alerta < 11,8 V durante 30 s) es orientativo. Perfil por defecto `smart_alternator`; se cambia en Ajustes > Opciones avanzadas. Ajustar con la primera prueba real. El PID 42 sigue siendo la tensión del módulo, no la de bornes.
- **Corte de inyección** (P1-6): `fuel_consumption.ts:isDecelFuelCut` usa PID 03 = 04 + lambda comandada >= 1,5 (o MAP < 40 kPa a > 1100 rpm sin PID 44). No está comprobado qué informa el EA211 en el PID 44 durante la retención.
- **VE calibrable** (P1-6): `calibrateVolumetricEfficiency` existe y está probada, pero **no hay UI** para meter un repostaje ni se persiste la VE: el trayecto sigue con `DEFAULT_ENGINE`.
- **Multi-ECU con hardware** (P1-1): ATH1/7DF probado con el simulador y con dobles; no se ha visto un Vgate real con varias ECU, otro relleno o CAN 29 bit. Si el adaptador rechaza ATH1 o ATSH7DF, se sigue sin cabeceras / por 7E0.
- **P1-10 cerrado en el bloque F**: `Traffic` en `core/`; la orquestación de `HealthScreen.tsx` pasó a `hooks/useHealthCheck.ts`, `hooks/useTripMonitor.ts` y `services/health_actions.ts`.
- **Mutex** (P1-4): prioridad hecha (alerta > interactivo > en vivo) y cancelación de pendientes al perder el enlace; sigue siendo un singleton de módulo (ver la entrada P2 anterior), no un scheduler por sesión.
- **Ruido en tests (preexistente, no causado por el bloque E)**: `HomeScreen.test.tsx` deja una llamada a expo-sqlite real tras el teardown de Jest (traza en la salida de `check.ps1`, la suite pasa).

### [P2] Bloque F de la auditoría 2026-11-29 (calidad de ingeniería): lo que queda
Origen: bloque F (`docs/AUDITORIA_2026-11-29.md`, P1-24/P1-25 + cobertura), rama `claude/loving-lamarr-fa5325`.
- **CI sin ejecutar todavía**: `.github/workflows/ci.yml` (type-check + lint + jest con umbral 80 %) se estrena con el primer push a main; no se ha visto correr en GitHub.
- **Backend congelado sigue siendo workspace**: fuera de `type-check` y de CI, pero `npm ci` aún instala sus dependencias (typeorm, noble, pg). Sacarlo de `workspaces` lo aligera, a cambio de perder `check.ps1 -Backend`.
- **ESLint mínimo**: sin Prettier ni reglas de estilo; `no-control-regex` desactivado en una línea a propósito (`elm327_codec.ts:CONTROL_BYTES`).
- **Test intermitente**: `usePinnedWidgets.test.tsx` falló 1 de 4 ejecuciones completas con expo-sqlite real (`SQLite.js:37`); probable fuga del teardown de `HomeScreen.test.tsx` (ver entrada del bloque E). Pasa aislado.
  - **Estado 2026-11-30 (UI paso 6)**: causa identificada en el paso 5: jest-expo deja `ExpoSQLite.exec` resolviendo `undefined` y `SQLite.js:37` hace `nativeResultSets.map(...)` dentro de un `.then`; el rechazo sin dueño, disparado por el flush diferido del logger, cae en el test que esté corriendo (`replay_integration.test.ts`, `usePinnedWidgets.test.tsx`). Arreglo: mock de result set vacío en `jest.setup.ts` + cancelación de la cola en `jest.after-env.ts`. Ningún test llama a `jest.resetModules`/`isolateModules`, así que el parche del módulo nativo no se pierde. Verificado: `check.ps1` 3/3 en verde, la primera justo tras `npm install` en un worktree nuevo, sin trazas `SQLite.js`/`torn down`. Si reaparece, reabrir con el log completo.
