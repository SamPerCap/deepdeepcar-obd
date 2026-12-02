# SPEC: Dashboard genérico por-sensor para cualquier código identificado (RF5 diferido de SPEC 0034)

## Objetivo
Que `DashboardScreen` acepte cualquier sensor identificado del catálogo (PID o DID, incluida lectura raw) vía la ref canónica de SPEC 0033, conservando las tres formas de render existentes (`gauge`/`line`/`boolean`) con la heurística de defaults para sensores sin metadatos curados — el RF5 que la SPEC 0034 difirió por corte de alcance (ver su sección "Reconciliación de alcance", 2026-07-22).

## Problema/Contexto
La SPEC 0034 generalizó Home y Telemetría avanzada al catálogo identificado, pero `DashboardScreen.tsx` y `navigation/types.ts` quedaron deliberadamente intactos (contrato 0034 §11.1: M-alto rozando L, corte pre-autorizado por la propia SPEC): el Dashboard sigue aceptando `{ sensor: SensorCatalogEntry }` y por tanto solo sabe pintar las entradas VAG derivadas. Un PID estándar identificado (p. ej. RPM) es anclable y legible en el grid, pero al no haber navegación tipada hacia Dashboard con ref genérica, no tiene vista de detalle.

Base ya disponible (no rehacer): refs canónicas `'PID:0C'/'DID:0093'` + `readCode()` (0033), `getDisplayMeta` generalizado a las 21 entradas con heurística de defaults y retro-compat odxId (0034, `lib/sensor_display_catalog.ts`), `useIdentifiedCatalog()` (0034).

## Requisitos Funcionales
- [x] RF1: `navigation/types.ts` — el param de Dashboard pasa a una forma que admita ref canónica (retro-compat con el param `sensor` actual o migración completa de los call-sites; decide el Arquitecto con grep de todos los `navigate('Dashboard'` en `src/`). **Hecho**: migración completa a `Dashboard: { ref: string }` (no había call-site runtime con `sensor`; grep en contrato §0). `RootNavigator` deriva el título vía `getDisplayMeta`.
- [x] RF2: `DashboardScreen` resuelve la ref vía `getDisplayMeta`/catálogo y lee en vivo vía `readCode()` (0033), con las tres vizKind existentes y la misma heurística de defaults que la vista avanzada (line por defecto; gauge si hay min/max curados; boolean para BITFIELD). **Hecho**: lectura vía `readCodeByRef` (mutex 0033); render ramifica boolean→`BitfieldView` / numérico(gauge|line)→`LinearView` (superconjunto gauge+chart, decisión de reconciliación CA2×RF2 en contrato §1).
- [x] RF3: Sensores sin identificar (raw): vista de detalle mínima con payload hex (`rawHex`/`sampleBytesHex` de 0033/0034), sin gráfica (no hay valor numérico), sin crash. **Hecho**: `RawView` (testIDs `raw-ref`/`raw-payload`/`raw-empty`).
- [x] RF4: Puntos de entrada: tocar un widget anclado del grid de Home y tocar una fila identificada de Telemetría avanzada navegan al Dashboard con la ref (hoy la fila avanzada no navega — verificar y cablear). **Hecho**: prop `onOpen` aditiva en `TelemetryWidgetCard`/`Grid`; cableada en `HomeScreen` y `TelemetryAdvancedScreen`.
- [x] RF5: Los tests existentes de `DashboardScreen.test.tsx` se actualizan a la forma nueva conservando la intención (contrato con tabla test-a-test, reglas §35/§36/§44). **Hecho**: mock `readSensor`→`readCodeByRef`, casos previos conservados + 2 nuevos (PID:0C, raw); +Card/Grid/Home onOpen. 5 tests nuevos.

## Requisitos No-Funcionales
- Cero dependencias nuevas, cero cambios nativos, shell Revlink intacto (recomposición, no restyle).
- Presentación pura + hooks; lectura solo vía `readCode` (mutex 0033), nunca acceso directo al transporte (§44).

## Criterios de Aceptación
- [x] CA1: navegar al Dashboard con `'PID:0C'` muestra nombre "Régimen motor", unidad rpm y lectura viva mockeada decodificada (oráculo verificado del catálogo 0032). **Verificado por test** (`DashboardScreen.test.tsx`, caso sensorRef PID:0C: título 'Régimen motor', `sensor-value`='1726 rpm', gauge presente).
- [x] CA2: navegar con el param legado actual (entrada VAG) rinde EXACTAMENTE igual que hoy (retro-compat; tests existentes conservados en intención). **Verificado por test** (IDE00201 line→gauge conservado, IDE00202 boolean, theming 0027 intactos).
- [x] CA3: ref sin identificar → vista raw sin crash. **Verificado por test** (sensorRef `PID:FE` → `raw-payload`='1AF8', sin gauge, sin throw).
- [x] CA4: suite mobile completa verde; typecheck limpio. **Verificado por el orquestador**: 59 suites / 534 tests verdes, `tsc --noEmit` EXIT 0 (2026-07-29).
- [ ] CA5 (manual, verificación del usuario): en dispositivo, tocar un widget del grid abre su dashboard y se ve correcto (Revlink, sin desbordes). **EN CURSO — el bug visual reportado (2026-07-30) se identificó: la aguja del `Gauge` circular se salía del lienzo (barrido de 270° no cabía en el viewBox de 120px). Corregido en SPEC 0039 (`GAUGE_VIEWBOX` dimensionado + invariante testeado). Queda `[ ]` hasta que el usuario verifique visualmente en el APK nuevo (§32); al confirmarlo se cierra esta CA5 junto con 0039 CA4.**

## Restricciones Arquitectónicas
- Mismo patrón de capas que 0034 (`services`/`hooks` puros, pantalla consumidora).
- El contrato debe incluir el grep de call-sites de navegación a Dashboard (§35/§36) y no introducir ningún camino de lectura fuera del mutex (§44).

## Archivos Afectados (previsto)
- `packages/mobile/src/navigation/types.ts` (MODIFICADO)
- `packages/mobile/src/screens/DashboardScreen.tsx` (MODIFICADO/REESCRITO según Arquitecto)
- `packages/mobile/src/screens/TelemetryAdvancedScreen.tsx` (MODIFICADO — RF4 navegación por fila)
- `packages/mobile/src/screens/HomeScreen.tsx` o `components/TelemetryWidgetGrid.tsx` (MODIFICADO — RF4 tap de widget)
- `packages/mobile/src/screens/DashboardScreen.test.tsx` + tests de lo anterior (ACTUALIZADOS)

## Dependencias / orden
- Depende de SPECs 0032/0033/0034 completadas. Última pieza de la serie de redefinición.
- CA5 puede validarse en la misma sesión de dispositivo/coche pendiente (0024 RF7, 0033 CA6, 0034 CA6/CA7).

## Esfuerzo Estimado
- [X] S/M — una pantalla + navegación tipada + cableado de dos puntos de entrada, sobre base ya generalizada; rango wall-clock de agentes esperado 25-50 min (`docs/LESSONS.md §2`).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (alcance = exactamente el RF5 diferido, con cita al corte) · Especificidad 8 (refs, módulos y heurísticas nombrados con su origen; decisión de param delegada al Arquitecto con la regla que la gobierna) · Contexto 9 (qué quedó fuera y por qué, verificado en contrato 0034 §11.1) · Accionabilidad 8 · Alcance 9 (S/M genuino). **Score ≈ 8.6/10 → PASA.**

## Retrospective

**Resultado**: verde a la primera, 0 deltas. Tests (Sonnet) + Dev (Opus) en paralelo sobre ficheros disjuntos (`tests/` vs `src/`) contra el contrato exacto (`0035_contract.md`); ambos aterrizaron sin fricción. Suite 529→534 (+5), typecheck EXIT 0, cobertura mobile 92.23%. Verificación independiente del orquestador (git diff de cada fichero + suite + typecheck) confirmó los autoinformes.

**Wall-clock**: Tests ~207s, Dev ~150s (paralelos) → núcleo ~3.5 min; más arquitectura/verificación/docs del orquestador. Muy por debajo del rango estimado 25-50 min de la SPEC — otro datapoint que confirma la calibración "cuenta ~4-5x menos" (`docs/LESSONS.md §2`): el número de la SPEC seguía razonando en horas-persona traducidas, no en minutos de agente en paralelo.

**Qué salió bien**:
- La decisión de reconciliación CA2×RF2 (contrato §1: detalle ramifica boolean-vs-numérico, no las tres formas de la tarjeta compacta) se tomó ANTES de orquestar, con los datos reales del catálogo (IDE00201 `vizKind:'line'` pero render histórico gauge) sobre la mesa. Evitó un rojo tardío por CA2. Confirma "aplica de entrada la mitigación que el diseño ya prescribió" (§4).
- El grep de call-sites del contrato §0 reveló que NINGÚN código runtime navegaba a Dashboard (punto de entrada muerto desde el rediseño de Home 0025) → habilitó la migración COMPLETA del param `{sensor}`→`{ref}` sin capa de retro-compat en ruta, y confirmó que `RootNavigator.test.tsx` no invoca la función `options` de Dashboard (no se rompía). Regla §35/§36 aplicada como es debido.

**Qué observar (evidencia → LESSONS.md §47)**: el `PROJECT_METADATA.json` traía **drift no propagado** — registraba mobile en 476 tests/55 suites (SPEC 0034) pero el baseline REAL medido esta sesión era 529/59. Los ~53 tests intermedios venían de los commits de la sesión de hardware real (bugfixes que originaron el backlog 0036-0038), aplicados **fuera de un ciclo `/orchestrate-feature`** y por tanto sin pasar por el paso Docs que actualiza el metadata. El orquestador lo detectó por MEDIR el baseline antes de fiarse del número registrado, y lo documentó con honestidad en vez de escribir `529+5` sobre una base falsa. Ver §47.

**Reglas vivas**: ninguna nueva a CLAUDE.md. Este ciclo confirma reglas existentes (contratos exactos = verde a la primera; grep de todos los call-sites §35/§36; cobertura medida no estimada §26; verificación programática del metadata §36). El datapoint de drift es evidencia (§47), no una regla nueva.
