# SPEC: Diagnostic Code Discovery — PID/DID Scanner + Persistent Catalog

> **Estado: PARCIAL (núcleo determinista completado 2026-07-08; RF-HW diferidos a sesión con hardware).**

## Objetivo
Descubrir automáticamente qué códigos de diagnóstico (PIDs OBD-II estándar y DIDs UDS propietarios VAG) responde la centralita del Seat Ibiza, clasificar cada respuesta y persistir el resultado en un catálogo reutilizable por vehículo y ECU — reemplazando el mapa de DIDs hardcodeado actual (`MapDidCodec` con 2 entradas) por un catálogo descubierto.

## Problema/Contexto
Hoy el sistema solo sabe leer los DIDs que un humano metió a mano en `defaultDidMap()` (`IDE00193`, `IDE00201`). Eso tiene dos límites graves:

1. **Los PIDs OBD-II estándar (SAE J1979)** están definidos por norma, pero **no todos los soporta cada ECU** — hay que preguntarle al coche cuáles responde (bitmask de soporte en PID `0x00`/`0x20`/`0x40`…).
2. **Los DIDs propietarios VAG** (bloques de medición reales del Ibiza: presión HVAC, corriente compresor, etc.) **no son públicos ni derivables** — el propio SPEC 0003 (D2) ya documentó que el mapa `string→bytes` no es aritmético. La única forma fiable de saber qué DIDs existen en esta ECU es **barrer el rango con `0x22` y registrar cuáles devuelven respuesta positiva `0x62`**.

Sin un descubridor + catálogo:
- Cada DID nuevo exige editar código y recompilar (viola la meta de escalabilidad de 0004 RF8).
- No sabemos qué datos ofrece realmente un vehículo concreto hasta probarlo a mano.
- No hay forma de arrancar el soporte de un OEM/modelo nuevo sin ingeniería inversa manual.

Este es el paso que convierte "leer los 2 sensores que conocemos" en "inventariar todo lo que la centralita expone".

## Reconciliación de alcance (spike hardware vs. núcleo determinista)

Siguiendo CLAUDE.md §4.2 ("SPEC de spike/hardware → orquestar solo el núcleo determinista"), esta SPEC separa explícitamente lo testeable headless de lo que exige un coche real. **Solo se orquesta la porción determinista.** La SPEC queda en `specs/active/` como **parcial** hasta una sesión con hardware.

### DENTRO de alcance (determinista, testeable con `IDeviceConnector`/`IProtocolHandler` mockeados)
- Lógica de barrido de PIDs OBD-II (construcción de tramas Mode 01, seguimiento de bitmask de continuación).
- Lógica de barrido de DIDs UDS (iteración de rango, envío `22 hi lo`, clasificación de respuesta por `0x62`/`0x7F`/timeout).
- Clasificación y modelado de resultados (`DiscoveredCode`).
- Persistencia del catálogo (repositorio + merge idempotente entre escaneos).
- Pacing/cancelación del escaneo (delay configurable, un request en vuelo a la vez, abort).
- Emisión de progreso (eventos scanned/total/found) para futura UI.

### FUERA de alcance (diferido a sesión con hardware — Vgate iCar Pro + Ibiza 6F)
- Ejecución real del escaneo sobre el coche y validación de que los DIDs descubiertos coinciden con la realidad.
- Confirmación del comportamiento ISO-TP multiframe del ELM327/Vgate (auto-reensamblado vs. crudo) — depende del firmware físico. La lógica de reensamblado, si hiciera falta, se especifica aparte.
- **Mapeo semántico** DID→significado (qué sensor es cada DID descubierto) — requiere ODX real o correlación empírica con el vehículo.
- `SecurityAccess` (`0x27`) para desbloquear DIDs que devuelvan NRC `0x33` (se **registran como "existe-pero-bloqueado"**, no se desbloquean).
- Barrido multi-ECU por direccionamiento CAN (0x7E0–0x7E7). Este núcleo escanea **la ECU actualmente conectada**; `ecuAddress` se modela como campo del catálogo para cuando el transporte soporte direccionamiento.

## Requisitos Funcionales

### Núcleo determinista (a implementar)
- [x] RF1: Escanear soporte de PIDs OBD-II Mode 01 — enviar `01 00`, parsear el bitmask de 32 bits, y seguir los PIDs de continuación (`0x20`, `0x40`, `0x60`, `0x80`, `0xA0`, `0xC0`) hasta que el bit de continuación sea 0 — `ObdPidScanner.scanSupportedPids(): Promise<number[]>` ✓ verificado
- [x] RF2: Escanear un rango de DIDs UDS — para cada DID en `[start, end]`, enviar `22 hi lo` y clasificar la respuesta — `UdsDidScanner.scanRange(start, end): Promise<DiscoveredCode[]>` ✓ verificado
- [x] RF3: Clasificar respuesta de DID: positiva `0x62` → `SUPPORTED` (capturar longitud + bytes de muestra); NRC `0x31` (requestOutOfRange) → `NOT_SUPPORTED`; NRC `0x33` (securityAccessDenied) → `LOCKED`; otro NRC → `NEGATIVE` (guardar el NRC); timeout → `INCONCLUSIVE` ✓ verificado
- [x] RF4: Modelar cada hallazgo como `DiscoveredCode` VO inmutable `{ kind, id, ecuAddress, status, payloadLength?, sampleBytes?, nrc? }` ✓ verificado
- [x] RF5: Persistir el catálogo por `(vehicleId, ecuAddress)` — `ICodeCatalogRepository.save()` / `load()` ✓ verificado
- [x] RF6: Merge idempotente al re-escanear — union por `id`; un hallazgo `SUPPORTED` nunca es degradado a `NOT_SUPPORTED` por un `INCONCLUSIVE` posterior (los timeouts no borran conocimiento confirmado) ✓ verificado
- [x] RF7: Pacing configurable — delay mínimo entre requests y **un solo request en vuelo** (el bus es serie); rango de DIDs configurable (no hardcodear 0x0000–0xFFFF) ✓ verificado
- [x] RF8: Cancelación cooperativa — un escaneo largo se puede abortar (`AbortSignal`), devolviendo lo descubierto hasta el momento ✓ verificado
- [x] RF9: Emitir progreso — callback/evento `{ scanned, total, found }` por cada N códigos, para consumo futuro de UI ✓ verificado
- [x] RF10: Orquestar escaneo completo (PIDs + DIDs) y persistir — `CodeDiscoveryService.discover(options): Promise<DiscoveryReport>` ✓ verificado

### Diferido a hardware (documentado, NO implementado ahora)
- [ ] RF-HW1: Ejecutar `discover()` real contra Vgate + Ibiza y validar el catálogo resultante — **deferred to hardware session**
- [ ] RF-HW2: Confirmar reensamblado ISO-TP multiframe del transporte físico — **deferred to hardware session**
- [ ] RF-HW3: Mapeo semántico DID→sensor (poblar `odx_formulas.json` desde el catálogo) — **deferred to hardware session**

> **Nota sesión hardware 2026-07-30**: el usuario ejecutó el descubrimiento **en la app Android** (el puerto móvil de `CodeDiscoveryService`, SPECs 0028/0036) y detectó **muchos** sensores sin abortar → RF-HW1 (correr `discover()` real y obtener un catálogo) queda **fuertemente validado por proxy** vía el puerto móvil (esta SPEC 0017 es la del backend, congelado). PERO: **RF-HW2** (reensamblado multi-frame ISO-TP) **no se ejercitó** (sigue fuera de alcance del codec — feature futura, ver nota de 0038) y **RF-HW3** (mapeo semántico DID→valor) **queda sin validar**: el usuario observó que algunos valores en vivo se muestran **distintos a la pantalla del coche**, lo que apunta justo a un decodificado/escalado o mapeo por afinar. Por eso la SPEC **no se cierra**. Concern registrado como observación 2026-07-30 (candidato a SPEC de verificación de decodificado).

## Requisitos No-Funcionales
- **Seguridad de bus**: nunca más de un request en vuelo; delay por defecto ≥ 30ms entre requests para no saturar el CAN/ELM327
- **Determinismo**: toda la lógica de escaneo/clasificación/merge testeable sin hardware, con `IDeviceConnector`/`IProtocolHandler` mockeados
- **Escalabilidad**: soportar rangos de miles de DIDs sin cargar todo en memoria de golpe (streaming de resultados vía callback de progreso)
- **Compliance**: SAE J1979 (Mode 01 PID support), ISO 14229-1 (UDS `0x22`/NRC)
- **Idempotencia**: re-escanear no corrompe ni pierde el catálogo previo
- **Config-driven**: rango de escaneo, delay, y ruta de persistencia vienen de configuración, no de constantes en código

## Criterios de Aceptación
- [x] CA1: `scanSupportedPids()` con respuesta `41 00 BE 1F A8 13` → devuelve la lista de PIDs cuyos bits están a 1, e incluye seguir a `01 20` porque el bit de continuación (PID 0x20) está a 1 — ✓ verificado con mock
- [x] CA2: `scanRange(0x0090, 0x0093)` con un DID que responde `62 00 93 18` → un `DiscoveredCode { kind:'DID', id:'0093', status:'SUPPORTED', payloadLength:1, sampleBytes:[0x18] }` — ✓ verificado
- [x] CA3: DID que responde `7F 22 31` → `DiscoveredCode { status:'NOT_SUPPORTED' }` — ✓ verificado
- [x] CA4: DID que responde `7F 22 33` → `DiscoveredCode { status:'LOCKED', nrc:0x33 }` — ✓ verificado
- [x] CA5: DID que hace timeout → `DiscoveredCode { status:'INCONCLUSIVE' }`, y el escaneo continúa con el siguiente DID (no aborta) — ✓ verificado
- [x] CA6: Merge — escaneo 1 marca `0093` como `SUPPORTED`; escaneo 2 lo devuelve `INCONCLUSIVE` (timeout) → el catálogo persiste `SUPPORTED` (RF6) — ✓ verificado
- [x] CA7: `AbortSignal.abort()` a mitad de escaneo → `scanRange` resuelve con los códigos descubiertos hasta ese punto, sin lanzar — ✓ verificado
- [x] CA8: Pacing — con delay=30ms configurado, los envíos al connector respetan el intervalo mínimo (verificado con fake timers) y nunca hay 2 requests solapados — ✓ verificado
- [x] CA9: Persistencia — `save()` seguido de `load()` para el mismo `(vehicleId, ecuAddress)` devuelve un catálogo equivalente (round-trip) — ✓ verificado
- [x] CA10: Tests cubren éxito, cada rama de clasificación, merge, cancelación y round-trip de persistencia; coverage ≥80% en las clases nuevas — ✓ 99% statements, 100% branches/functions

## Restricciones Arquitectónicas
- **SOLID / ISP**: interfaces mínimas y separadas — `IObdPidScanner`, `IUdsDidScanner`, `ICodeCatalogRepository` (Core), implementaciones en Infrastructure
- **Clean Arch**: `CodeDiscoveryService` (Application) inyecta las interfaces; no crea escáneres ni repos con `new`
- **DI**: reutilizar el patrón Inversify existente (`di_container.ts`, `TYPES`); cuidado con args de constructor no inyectados → `@unmanaged()` (lección SPEC 0003)
- **Reutilización**: el `UdsDidScanner` consume el `IProtocolHandler` existente para `readDataByIdentifier`; el `ObdPidScanner` consume `IDeviceConnector` directamente (Mode 01 no es UDS `0x22`) — NO duplicar la lógica de timeout/retry de `UDSHandler`
- **OCP**: añadir un tipo de código o una nueva estrategia de clasificación no debe requerir tocar el orquestador
- **No hardcoding**: rango de DIDs y delay en config

## Domain Entities & Value Objects

### Value Objects (Core)
- `DiscoveredCode`
  - `kind`: `'PID' | 'DID'`
  - `id`: string (ej. `'0C'` para PID RPM, `'0093'` para DID)
  - `ecuAddress`: string (ej. `'7E0'`; por defecto la ECU conectada)
  - `status`: `'SUPPORTED' | 'NOT_SUPPORTED' | 'LOCKED' | 'NEGATIVE' | 'INCONCLUSIVE'`
  - `payloadLength?`: number (si SUPPORTED)
  - `sampleBytes?`: number[] (primera respuesta capturada, para inspección)
  - `nrc?`: number (si NEGATIVE/LOCKED)
  - valida formato de `id` (hex) y coherencia (`payloadLength` solo si SUPPORTED)

- `DiscoveryReport`
  - `vehicleId`, `ecuAddress`
  - `codes`: `DiscoveredCode[]`
  - `stats`: `{ scanned, supported, locked, inconclusive }`

### Config
- `DiscoveryOptions`
  - `didRange`: `{ start: number; end: number }`
  - `delayMs`: number
  - `includePidScan`: boolean
  - `signal?`: AbortSignal

### Exceptions (Core)
- reutilizar `TimeoutError`, `UDSNegativeResponseError`, `ProtocolError` existentes; **no** crear nuevas salvo `CatalogPersistenceError` si el repo lo requiere

## Services Involved

### Infrastructure
- `ObdPidScanner implements IObdPidScanner` — Mode 01 support bitmask sobre `IDeviceConnector`
- `UdsDidScanner implements IUdsDidScanner` — barrido `0x22` sobre `IProtocolHandler` + clasificación de respuesta
- `FileCodeCatalogRepository implements ICodeCatalogRepository` — persistencia JSON (patrón `odx_formulas.json` / loader fail-fast de 0004), con path por `(vehicleId, ecuAddress)`

### Application
- `CodeDiscoveryService` — orquesta PID scan + DID scan, aplica pacing/cancelación, hace merge y persiste; emite progreso

### Interfaces (Core)
- `IObdPidScanner { scanSupportedPids(signal?): Promise<number[]> }`
- `IUdsDidScanner { scanRange(start, end, opts): Promise<DiscoveredCode[]> }`
- `ICodeCatalogRepository { save(report): Promise<void>; load(vehicleId, ecuAddress): Promise<DiscoveryReport | null> }`

## Business Rules
- BR1: **Un solo request en vuelo** — el bus diagnóstico es serie; nunca paralelizar envíos
- BR2: Un `SUPPORTED` confirmado no se degrada por un `INCONCLUSIVE` posterior (RF6) — los timeouts son ruido, no evidencia de ausencia
- BR3: NRC `0x31` (requestOutOfRange) es la señal canónica de "DID no existe" en VAG UDS
- BR4: NRC `0x33` (securityAccessDenied) significa "existe pero bloqueado" — es información valiosa, se cataloga como `LOCKED`
- BR5: Un timeout NO aborta el escaneo — se registra `INCONCLUSIVE` y se continúa (BR3 de 0003 dice "cerrar sesión y reconectar" en timeout de una lectura puntual; aquí, en barrido masivo, se prioriza continuar)
- BR6: El rango de DIDs se acota por configuración; barrer 0x0000–0xFFFF completo (65536 requests × 30ms ≈ 33 min) es una decisión explícita del operador, no el default

## Data Flow

```
┌──────────────────────────────────────────────────────────┐
│ Application: CodeDiscoveryService.discover(options)        │
│                                                            │
│  1. (si includePidScan) ObdPidScanner.scanSupportedPids() │
│     ├─ send [0x01,0x00] → resp [0x41,0x00, BE,1F,A8,13]  │
│     ├─ parse bitmask → PIDs 0x01..0x20 soportados         │
│     └─ si bit 0x20 set → send [0x01,0x20] → repetir       │
│                    ↓ number[] de PIDs                      │
│  2. UdsDidScanner.scanRange(start, end, {delay, signal})  │
│     └─ por cada DID:                                       │
│        ├─ IProtocolHandler.readDataByIdentifier(did)     │
│        ├─ 62 xx xx <data> → SUPPORTED (len, sample)      │
│        ├─ 7F 22 31       → NOT_SUPPORTED                  │
│        ├─ 7F 22 33       → LOCKED                         │
│        ├─ timeout        → INCONCLUSIVE (continúa)       │
│        ├─ emit progress {scanned,total,found}            │
│        └─ await delay(delayMs)  ← pacing                  │
│                    ↓ DiscoveredCode[]                     │
│  3. merge(catálogo previo, hallazgos)  ← RF6/BR2         │
│                    ↓ DiscoveryReport                      │
│  4. ICodeCatalogRepository.save(report)                  │
└──────────────────────────────────────────────────────────┘
                    ↓ UDS/OBD over BLE (diferido a HW)
              Vgate iCar Pro → CAN → Seat Ibiza (ECU 7E0)
```

## Archivos Afectados (plan; reconciliar contra disco antes de orquestar)

### Core
- `packages/backend/src/core/value_objects/discovered_code.ts` (NEW)
- `packages/backend/src/core/value_objects/discovery_report.ts` (NEW)
- `packages/backend/src/core/interfaces/obd_pid_scanner.ts` (NEW)
- `packages/backend/src/core/interfaces/uds_did_scanner.ts` (NEW)
- `packages/backend/src/core/interfaces/code_catalog_repository.ts` (NEW)
- `packages/backend/src/core/exceptions/catalog_persistence_error.ts` (NEW, si aplica)

### Infrastructure
- `packages/backend/src/infrastructure/obd_pid_scanner.ts` (NEW)
- `packages/backend/src/infrastructure/uds_did_scanner.ts` (NEW)
- `packages/backend/src/infrastructure/file_code_catalog_repository.ts` (NEW)

### Application
- `packages/backend/src/application/services/code_discovery_service.ts` (NEW)

### DI & Config
- `packages/backend/src/di_container.ts` (MODIFIED — nuevos TYPES + bindings)
- `packages/backend/src/config.ts` (MODIFIED — `DiscoveryOptions` defaults)

### Nota de integración
- El `MapDidCodec`/`defaultDidMap()` actual (`did_codec.ts`) **no se borra** en esta SPEC; se mantiene como fallback. La sustitución del mapa hardcodeado por el catálogo descubierto es un paso posterior (requiere el mapeo semántico RF-HW3).

## Tests Requeridos

### Unit Tests
- [ ] `ObdPidScanner`: bitmask parsing (todos-a-1, todos-a-0, mixto), seguimiento de continuación, corte cuando bit de continuación = 0
- [ ] `UdsDidScanner`: cada rama de clasificación (SUPPORTED/NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE)
- [ ] `UdsDidScanner`: pacing con fake timers (respeta delayMs, sin solapamiento)
- [ ] `UdsDidScanner`: cancelación por AbortSignal a mitad de rango
- [ ] `DiscoveredCode`: validación de formato hex y coherencia payloadLength/status
- [ ] merge idempotente: SUPPORTED no degradado por INCONCLUSIVE (RF6/BR2)
- [ ] `FileCodeCatalogRepository`: round-trip save/load; load de inexistente → null

### Integration Tests
- [ ] `CodeDiscoveryService.discover()` con `IDeviceConnector`/`IProtocolHandler` mockeados: PID scan + DID scan + merge + persist end-to-end
- [ ] Re-escaneo: segundo `discover()` mergea sobre el catálogo del primero sin pérdida

### Mock Responses
```typescript
// tests/mocks/discovery_responses.ts
export const PID_SUPPORT_00 = Buffer.from([0x41, 0x00, 0xBE, 0x1F, 0xA8, 0x13]);
export const DID_SUPPORTED   = Buffer.from([0x62, 0x00, 0x93, 0x18]);
export const DID_OUT_OF_RANGE= Buffer.from([0x7F, 0x22, 0x31]);
export const DID_LOCKED      = Buffer.from([0x7F, 0x22, 0x33]);
```

## Esfuerzo Estimado
- [X] M (1-2 días) — solo el núcleo determinista
- [ ] L (3-5 días)

**Wall-clock agentes esperado**: ~110-140 minutos (calibrar: histórico reciente ~4-5x por debajo del rango, ver CLAUDE.md §4.1 y `docs/LESSONS.md §2`)

**Nota**: la porción de hardware (RF-HW1..3) NO cuenta en esta estimación — es una sesión posterior con el coche.

---

## Notas Técnicas

### OBD-II Mode 01 — PID support bitmask
```
Request : 01 00
Response: 41 00 BE 1F A8 13
          │  │  └────┬────┘
          │  │       └ 4 bytes = 32 bits, uno por PID 0x01..0x20
          │  └ echo PID 0x00
          └ 0x40 + 0x01 (positive response de Mode 01)

Bit más significativo del byte 1 = PID 0x01. Si el bit de PID 0x20 está a 1,
la ECU soporta más PIDs → repetir con "01 20", luego "01 40", etc.
```

### UDS ReadDataByIdentifier — clasificación
```
22 00 93            → request DID 0x0093
62 00 93 18         → SUPPORTED (payload 1 byte: 0x18)
7F 22 31            → NOT_SUPPORTED (requestOutOfRange)
7F 22 33            → LOCKED (securityAccessDenied)
(sin respuesta)     → INCONCLUSIVE (timeout)
```

### Por qué barrido y no lista fija
El mapeo DID→bytes no es aritmético (SPEC 0003 D2) y VAG no publica el catálogo. El barrido con clasificación por NRC es el método estándar de la comunidad (VCDS/OpenOBD) para inventariar una ECU desconocida. El mapeo semántico (qué mide cada DID descubierto) es un problema aparte, diferido a hardware + ODX.

## Decisiones de Diseño
- **PID scan vía `IDeviceConnector` directo**: Mode 01 no es UDS; reutilizar `IProtocolHandler` obligaría a forzar semántica de sesión que Mode 01 no tiene
- **DID scan vía `IProtocolHandler`**: reutiliza timeout/retry/NRC parsing ya probados de `UDSHandler` (no reinventar)
- **Timeout = INCONCLUSIVE, no error**: en barrido masivo, abortar por un timeout perdería todo el progreso
- **Merge conservador (BR2)**: el conocimiento confirmado gana al ruido; permite escaneos incrementales
- **Persistencia JSON primero**: sigue el patrón `odx_formulas.json`; migrable a SQLite (SPEC 0007) sin cambiar la interfaz `ICodeCatalogRepository`
- **`ecuAddress` en el modelo desde ya**: aunque el transporte actual sea mono-ECU, evita una migración de esquema cuando llegue el multi-ECU

## Roadmap Futuro
- **Fase HW**: ejecutar el escaneo real, validar contra el Ibiza, confirmar ISO-TP multiframe
- **Mapeo semántico**: correlacionar DIDs descubiertos con ODX/label files → poblar `odx_formulas.json` automáticamente
- **SecurityAccess**: desbloquear DIDs `LOCKED` vía `0x27` (requiere seed/key del OEM)
- **Multi-ECU**: barrer 0x7E0–0x7E7 cuando el transporte soporte direccionamiento
- **UI de catálogo**: pantalla que muestre el inventario descubierto (consume RF9 progreso)

---

## Prompt-Score (autoevaluación spec-writer)

- **Claridad: 9/10** — objetivo en una frase, separación núcleo/hardware explícita, cada RF con firma
- **Especificidad: 9/10** — contratos exactos (VOs, interfaces, clasificación por NRC), mocks concretos, CAs verificables
- **Contexto: 9/10** — enlaza con 0003/0004 reales verificados en disco, explica por qué barrido vs. lista
- **Accionabilidad: 8/10** — orquestable headless tal cual; la parte HW queda claramente diferida
- **Alcance: 8/10** — M acotado al núcleo determinista; riesgo de crecer si se cuela el mapeo semántico (mitigado por la sección de Reconciliación)

**Score global: 8.6/10 → PASA (≥7)**

---

## Retrospective

**Tier**: full 5+1 (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → Retrospective Sonnet), solo sobre el núcleo determinista (RF1-RF10/CA1-CA10). La sección "Reconciliación de alcance" ya venía resuelta al entrar a orquestar — cero rondas de ida y vuelta con el usuario para descopar RF-HW1..3.

**Qué salió bien**: el patrón "contratos exactos = verde a la primera" (el Architect persistió el contrato completo a `docs/design/0017_design.md`, Tests∥Dev sobre `tests/` vs `src/` disjuntos) volvió a funcionar — Dev reportó cero desviaciones y typecheck limpio. Review, dirigido a wiring/correctitud, cazó una fuga de inmutabilidad en `DiscoveredCode` (constructor no copiaba `sampleBytes` defensivamente) sin instrucción adicional específica.

**Qué no salió bien (3 fricciones, detalle en `docs/RETROSPECTIVE.md` entrada 0017 y `docs/LESSONS.md`)**:
1. Un worked example hand-computed en el contrato (`0x1F → 6 PIDs`, cálculo incorrecto; `0x1F` tiene 5 bits a 1) fue transcrito por Tests como oráculo, produciendo 2 tests rojos pese a que la fórmula normativa y la implementación de Dev eran correctas. Un 3er test falló por un mock de continuación mal formado (echo `0x00` en vez de `0x20`). Corregido en tests + en el propio design doc. → `docs/LESSONS.md §14`.
2. Docs (Haiku) produjo stats duplicadas/adivinadas en `PROJECT_METADATA.json` (`tests_backend: 492` confundiendo project-node con package-combinado; `total_tests: 584` en vez de 590) por no habérsele pasado el desglose por-jest-project ya calculado — corregido por el orquestador vía `jest --selectProjects`. → `docs/LESSONS.md §15`.
3. (Menor, sin nueva regla) Review confirmó que el enfoque en wiring/correctitud (§12) también atrapa gaps de VO clásicos. → `docs/LESSONS.md §16`.

**Wall-clock**: estimado ~110-140 min (núcleo determinista) vs. real ~12 min de agentes-activos de ingeniería (Architect+Tests∥Dev+Review) — dentro del patrón ~4-5x por debajo. Docs fue un outlier de ~22 min, casi igualando el estimado completo por sí solo, y fue también la fuente de la fricción #2.

**Recordatorio de estado**: esta SPEC queda **PARCIAL** en `specs/active/`, NO se mueve a `completed/`. RF-HW1 (ejecución real Vgate+Ibiza), RF-HW2 (confirmar ISO-TP multiframe) y RF-HW3 (mapeo semántico DID→sensor) siguen pendientes de una sesión con hardware real.
