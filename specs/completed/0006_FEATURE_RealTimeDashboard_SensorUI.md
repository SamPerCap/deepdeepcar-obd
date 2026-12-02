# SPEC: Real-time Dashboard & Sensor UI

## Objetivo
UI móvil (React Native + Expo) que muestre el sensor principal (presión HVAC, IDE00193) en tiempo real: gauge de aguja, valor/rango/estado, alerta si fuera de rango, historial gráfico y botón de reconexión, con auto-refresh cada 500ms.

## Problema/Contexto
El usuario quiere "ver presión AC en tiempo real". El backend ya expone `GET /api/sensors/:id/readings` (SPEC 0003). Falta la capa de presentación móvil que lo consuma y lo muestre de forma clara y robusta.

## Reconciliación con el dominio actual (añadida en validación, 2026-07-04)
**Estado real verificado:**
- Mobile tiene `device_api.ts`, `useConnection.ts`, `device_store.ts` (Zustand), `DevicesScreen.tsx`, `ble_scanner.ts`. NO existe `sensor_api.ts` — hay que crearlo.
- Backend `GET /api/sensors/:id/readings` (0003) devuelve **`{ did, value, unit, withinRange, range: [min,max] }`** (definido en `sensor_reading_service.ts`). El `SensorReadingDTO` de `packages/shared` tiene OTRA forma (`{ sensorId, value, unit, status, timestamp }`) y NO lo usa ese endpoint. El cliente móvil DEBE usar la forma HTTP real.
- En runtime real, ese endpoint devuelve **503** (BLE es stub desde 0003) hasta que aterrice el transporte BLE. El dashboard mostrará el estado de error + botón reconectar (RF7). En tests se mockea axios.
- `react-native-svg` **ya instalado** (13.9.0, Expo SDK 49-compatible) por el orquestador para esta SPEC. NO se usa `react-native-charts-wrapper` (no compatible con Expo Go).

**Decisiones de alcance confirmadas con el usuario (2026-07-04):**
1. **Gauge (RF2) y LineChart de historial (RF6) → ambos con `react-native-svg`**, implementados a mano. Una sola dependencia nativa, Expo-compatible. Se descarta `react-native-charts-wrapper`.
2. **Buffer de historial (RF6): ventana circular de 100 puntos** (~50s a 500ms). Se ignora el "1 hora" de la SPEC original por incoherente; se documenta.
3. **Prioridad: robustez, sencillez, buena documentación y wiring fácil entre piezas. Tests en segundo plano** (app de uso personal): tests ligeros tipo smoke (render sin crash, hook dispara en intervalo, umbral de alerta, tope del buffer), SIN exhaustividad y SIN romper los 42 tests mobile existentes.
4. **DTO**: definir la forma real de la respuesta como tipo compartido (`SensorReadingResponseDTO` en `packages/shared`, forma `{ did, value, unit, withinRange, range }`) y usarlo en el cliente móvil; el Arquitecto decide si alinear también el backend a ese tipo (bajo riesgo, misma forma) o dejarlo.

## Requisitos Funcionales
- [x] RF1: `DashboardScreen` muestra el sensor principal (presión HVAC IDE00193).
- [x] RF2: Gauge visual de aguja rotativa (react-native-svg), rango 0–25 bar.
- [x] RF3: Valor actual, rango normal y estado (OK / Warning / Error).
- [x] RF4: Auto-refresh cada 500ms (polling `GET /api/sensors/IDE00193/readings`) vía hook `useAutoRefresh`.
- [x] RF5: Alerta visual (banner rojo) si presión < 2 o > 25 bar (fuera de rango).
- [x] RF6: Historial gráfico (LineChart svg) con ventana circular de 100 puntos.
- [x] RF7: Botón "Reconectar" visible cuando el sensor no responde / desconectado.

## Criterios de Aceptación
- [x] CA1: `DashboardScreen` monta sin errores (smoke test render).
- [x] CA2: Gauge refleja el valor recibido (ej. 12.0 bar → aguja en la posición proporcional). *(smoke test de render; proporcionalidad exacta = verificación manual)*
- [x] CA3: `useAutoRefresh` dispara el fetch en el intervalo configurado (verificable con fake timers).
- [x] CA4: valor fuera de rango (<2 o >25) → estado Error + `AlertBanner` visible.
- [x] CA5: el historial acumula puntos y respeta el tope de 100 (el 101º descarta el más antiguo).
- [ ] CA6: (runtime, no unit) sin lag perceptible — objetivo <16ms/frame; **pendiente de verificación manual en runtime Expo** (no medido en esta orquestación).
- [x] CA7: en error de red / 503 → estado desconectado + botón Reconectar (RF7).

## Restricciones Arquitectónicas
- Clean/SRP: `sensor_api.ts` (HTTP), `useAutoRefresh` (polling genérico reutilizable), `useSensorReadings` o lógica en pantalla (orquestación + buffer), componentes de presentación puros (`Gauge`, `AlertBanner`, `LineChart`) sin fetch dentro.
- Estado: seguir el patrón Zustand existente si hace falta estado compartido; si el dashboard es autónomo, estado local con hooks es aceptable (documentar la decisión).
- Robustez: manejar 503/red caída sin crashear (estado de error + reconnect), limpiar el intervalo al desmontar (sin fugas), buffer con tope duro.
- Tipos: sin `any`; usar el DTO compartido para la respuesta.
- Documentación: cada componente/hook con JSDoc claro; wiring documentado (cómo encajan pantalla → hook → api → componentes).

## Umbrales de estado (RF3/RF5) — explícitos
- **OK**: valor dentro de `range` [min,max] del backend (o dentro de 2–25 si no hay range).
- **Error**: valor < 2 o > 25 bar (fuera de límites físicos) → AlertBanner rojo.
- **Warning**: fuera del `range` normal del backend pero dentro de 2–25 (cerca del límite). (Si el Arquitecto simplifica a solo OK/Error por robustez, documentarlo.)

## Archivos Afectados
- `packages/shared/src/dto.ts` — +`SensorReadingResponseDTO { did, value, unit, withinRange, range: [number,number] }`
- `packages/mobile/src/services/sensor_api.ts` (new) — `getSensorReading(did): Promise<SensorReadingResponseDTO>`
- `packages/mobile/src/hooks/useAutoRefresh.ts` (new) — polling genérico con intervalo + cleanup
- `packages/mobile/src/screens/DashboardScreen.tsx` (new) — orquesta fetch + buffer + render
- `packages/mobile/src/components/Gauge.tsx` (new, svg)
- `packages/mobile/src/components/AlertBanner.tsx` (new)
- `packages/mobile/src/components/LineChart.tsx` (new, svg)
- (opcional) `packages/mobile/src/App.tsx` — enrutar/mostrar DashboardScreen si aplica al patrón existente

## Tests Requeridos (ligeros — prioridad del usuario)
- `useAutoRefresh`: dispara el callback en el intervalo (fake timers) y limpia al desmontar.
- `DashboardScreen`: monta sin crash con un `getSensorReading` mockeado (render smoke), muestra el valor, y muestra AlertBanner cuando el valor está fuera de rango.
- Lógica de buffer: al superar 100 puntos, descarta el más antiguo (test de la función pura del buffer).
- Regresión: los 42 tests mobile existentes siguen verdes.

## Esfuerzo Estimado
- [X] M
- Wall-clock agentes esperado: ~60-90 min (nota calibración §4.1: probablemente ~4-5x menos en agente-activo).

## Retrospective — SPEC 0006

_(Primera feature MOBILE/UI del workflow. Retrospective ejecutada inline por el orquestador para conservar presupuesto de sesión tras un corte de límite; mismo alcance que el Agente Retrospective.)_

### Qué salió mal
- **1 test rojo** (`useAutoRefresh.test.ts`): usaba `advanceTimersByTime` (síncrono), que no drena microtasks; el guard anti-solape del hook resetea `inFlight` en un `finally` async, así que el 2º tick lo veía aún en vuelo. **No es bug de producción** (con timers reales pasan 500ms y el microtask se drena). Fix: `advanceTimersByTimeAsync`.
- **Docs (Haiku) no marcó los RF/CA** como `[x]` en la SPEC (su checklist se lo pedía; lo interpretó como "post-Docs"). Lo marcó el orquestador, dejando **CA6 sin marcar** honestamente (rendimiento <16ms es runtime Expo, no medido).
- **CA6 no verificable** en orquestación headless: las features mobile/UI tienen CAs de runtime (perf, aspecto visual) que el workflow no puede cerrar → quedan para verificación manual del usuario.

### Qué se puede mejorar/optimizar
- Reconciliación (prompt-score 5/10) evitó un desastre: la SPEC asumía `react-native-charts-wrapper` (incompatible con Expo Go), no listaba `sensor_api.ts`, tenía DTO en conflicto y la incoherencia "1h/100 puntos". El Paso 1 lo cazó; 4 decisiones confirmadas con el usuario lo reencauzaron.
- Gap de entorno: `yarn` no está en PATH (ni Bash ni PowerShell). Instalación de deps vía `corepack yarn install` en PowerShell. Documentado en QUICK_REFERENCE.
- El orquestador des-arriesgó la fase paralela instalando `react-native-svg` él mismo y verificando 42/42 antes de lanzar Tests+Dev.

### Precisión de estimación
- Estimado: M / ~60-90 min agentes — Real: M / ~20 min de agentes activos (Dev ~11min, el más largo por 10 archivos + 2 svg con JSDoc). **5º datapoint**, ~3-4x por debajo (patrón consistente: 0001 alineado; 0003/0004/0005 ~4-5x; 0006 ~3-4x).

### Patrones para skill reutilizable
- `real-time-polling-ui` (documentada en SKILLS.md): `useAutoRefresh` (latest-ref + guard inFlight + cleanup) + funciones puras (`classifyReading`/`pushReading`) + componentes svg puros desacoplados del fetch.

### Acción sobre CLAUDE.md / templates
- §4.1: 5º datapoint de wall-clock añadido.
- §4.2/Docs: marcar RF/CA como `[x]` es responsabilidad explícita de Docs (sin marcar CAs no verificadas, p.ej. rendimiento runtime).
- Nota nueva: features mobile/UI deben marcar sus CAs de runtime (perf/visual) como "verificación manual del usuario" desde la SPEC.
- Deuda menor observada (NIT de Review): `API_BASE_URL` duplicado en `device_api.ts` y `sensor_api.ts` (2 copias) — regla de tres, extraer si aparece una 3ª.
