# SPEC: Limpiar VIN y Matrícula del hero del vehículo (quitar placeholders muertos)

## Objetivo
Eliminar del hero del vehículo los meta-chips "VIN" y "Matrícula", que muestran siempre un `"—"` hardcodeado sin cablear a ninguna lectura real, para no mostrar datos vacíos/inertes al usuario aunque haya enlace activo.

## Problema/Contexto
Bug de UI encontrado probando el APK (2026-07-26): en el panel principal, con el badge en "Enlace activo", el **VIN y la Matrícula salen siempre como `—`**.

Causa raíz verificada en código: en `packages/mobile/src/components/VehicleInfoCard.tsx:76-78` la fila de meta-chips es:
```tsx
<MetaChip label="Plataforma" value={platform} valueTestID="vehicle-platform" />
<MetaChip label="VIN" value="—" />
<MetaChip label="Matrícula" value="—" />
```
VIN y Matrícula tienen el `value` hardcodeado a `"—"` — nunca se cablearon a ninguna fuente de datos, así que da igual el estado de conexión: siempre vacíos.

Decisiones (confirmadas con el usuario, 2026-07-26):
- **Matrícula: eliminar.** No se obtiene de la centralita — es un dato administrativo que el ECU no conoce. No tiene sentido reservarle un chip.
- **VIN: quitar el placeholder muerto por ahora.** Coherente con la regla del proyecto de no mostrar datos falsos/simulados (misma línea que el fix de los gauges no-data). El VIN **sí** es obtenible del vehículo (OBD Mode 09 PID 02 / UDS DID `F190`), pero cablearlo a una lectura real es una **feature futura aparte**, NO parte de este bugfix.

Contexto para el Arquitecto (no forma parte de este bug): el nombre del vehículo y la plataforma que muestra el hero también son constantes hardcodeadas en `HomeScreen` (`VEHICLE`/`PLATFORM`), no leídas del coche — se deja anotado por si en el futuro se generaliza la identidad del vehículo, pero queda fuera de alcance aquí.

## Requisitos Funcionales
- [x] RF1: Eliminar el chip "Matrícula" de `VehicleInfoCard` (`VehicleInfoCard.tsx:78`). **Hecho.**
- [x] RF2: Eliminar el chip "VIN" con su placeholder `"—"` (`VehicleInfoCard.tsx:77`). No se sustituye por una lectura real en esta SPEC. **Hecho.**
- [x] RF3: Conservar el chip "Plataforma" (valor real por prop) y el resto del hero (silueta, badge de enlace, nombre) intactos. **Hecho** (solo se quitaron las 2 líneas de VIN/Matrícula; Plataforma con `valueTestID="vehicle-platform"` intacto).
- [x] RF4: Dejar constancia en el propio texto de la SPEC (sección de notas) de que el VIN real (Mode 09 PID 02 / UDS F190) es una feature futura, para no perder la idea. **Hecho** (sección "Nota de feature futura" al pie).

## Requisitos No-Funcionales
- Presentación pura: `VehicleInfoCard` sigue siendo props-in/JSX-out, sin lógica nueva ni lecturas. Sistema de diseño Revlink intacto (solo se quitan dos chips).
- Cero dependencias nuevas. Sin cambios de datos ni de navegación.

## Criterios de Aceptación
- [x] CA1: `VehicleInfoCard` ya no renderiza ningún chip "Matrícula" ni "VIN" (ni su `"—"`); sí renderiza "Plataforma" con su valor. **Verificado** (grep: cero `VIN`/`Matrícula`/`"—"` en el componente; `vehicle-platform` conservado).
- [x] CA2: no queda ningún `"—"` hardcodeado como valor de meta-chip en el componente. **Verificado** (grep limpio).
- [x] CA3: toda la suite mobile sigue verde; `VehicleInfoCard.test.tsx` se actualiza quitando/ajustando las aserciones que dependan de los chips VIN/Matrícula, y no queda ningún test huérfano referenciándolos. **Verificado**: 60 suites / 557 tests verdes, `tsc` EXIT 0. El test NO aseveraba nada sobre VIN/Matrícula (ni sobre el valor de Plataforma), así que no había aserciones huérfanas que quitar — se confirmó con grep antes de editar.
- [x] CA4 (manual, verificación del usuario): en el hero de Home ya no aparecen VIN ni Matrícula vacíos. **VERIFICADO por el usuario (dispositivo real, 2026-07-30): el hero ya no muestra VIN ni Matrícula. CA cerrada.**

## Restricciones Arquitectónicas
- Componente de presentación pura (mismo patrón que el resto de `packages/mobile/src/components`).
- Cambio puramente de UI: cero lógica de dominio, cero servicios/hooks nuevos.

## Archivos Afectados (previsto)
- `packages/mobile/src/components/VehicleInfoCard.tsx` (MODIFICADO — quitar 2 chips)
- `packages/mobile/src/components/VehicleInfoCard.test.tsx` (MODIFICADO — aserciones)

## Dependencias / orden
- Independiente de 0036 y 0037. Trivial y sin riesgo; puede orquestarse en cualquier momento.

## Esfuerzo Estimado
- [X] S — quitar dos chips de un componente de presentación + actualizar sus tests; rango wall-clock de agentes esperado 15-30 min (`docs/LESSONS.md §2`).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (qué se quita y por qué, en una frase) · Especificidad 9 (fichero:línea exactas de los tres chips) · Contexto 9 (decisión del usuario registrada; por qué matrícula no existe y VIN sí pero futuro) · Accionabilidad 9 (cambio mecánico sin decisiones pendientes) · Alcance 9 (S mínimo). **Score ≈ 9.0/10 → PASA.**

## Nota de feature futura (no implementar en este bugfix)
Leer el **VIN real** del vehículo y mostrarlo en el hero: OBD-II **Mode 09 PID 02** (VIN, respuesta multi-frame ISO-TP) o **UDS DID `F190`**. Requiere reensamblado multi-frame ISO-TP (hoy fuera de alcance en el codec) — candidata a SPEC propia cuando se aborde el multi-frame.

## Retrospective

**Resultado**: verde a la primera. Cambio de presentación puro (quitar 2 líneas de JSX), suite 557/60 verde sin cambios, typecheck EXIT 0, cobertura 92.33% (sin cambio material).

**Decisión de proceso — right-sizing (Orchestration Efficiency Policy, GLOBAL v1.2)**: por ser una feature **S** genuina, cero decisiones de diseño y mecánica, se orquestó **inline** (el orquestador Opus 4.8 hace el cambio directamente) en vez de lanzar la flota de 5 agentes + contrato persistido + Tests/Dev en paralelo. Lanzar sub-agentes de arranque en frío para quitar 2 líneas es exactamente el sobrecoste de "meta" que la política previene (la retrospectiva de SPEC 0011 midió ~58% de tokens en meta para una feature S). Se conservó la disciplina de calidad: grep de call-sites antes de editar, verificación de suite+typecheck+cobertura, y el mismo pipeline de Docs/marcado de RF-CA. Datapoint que respalda la política de escalar agentes al tamaño.

**Nota de saneamiento**: el test `VehicleInfoCard.test.tsx` no aseveraba nada sobre los chips VIN/Matrícula (ni sobre el valor del chip Plataforma) — se confirmó con grep antes de editar, así que CA3 ("quitar aserciones huérfanas") se cumplió sin tocar el test. Buen recordatorio de verificar la dependencia real test→código antes de asumir que "hay que actualizar el test".

**Reglas vivas**: ninguna nueva a CLAUDE.md ni a `docs/LESSONS.md`. Confirma la Orchestration Efficiency Policy (escalar al tamaño) y el hábito de grep-antes-de-asumir.

## Estado del backlog
Con esta SPEC, `specs/backlog/` queda **VACÍO**. Pendiente global: las verificaciones manuales de hardware (CA5/CA4) de 0024/0011/0017/0035/0036/0037/0038 y las SPECs de hardware 0011/0017/0024 que esperan sesión con el coche.
