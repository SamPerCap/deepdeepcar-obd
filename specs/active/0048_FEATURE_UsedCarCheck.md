# SPEC 0048 — Revisión de coche de segunda mano

Estado: active (parcial: CA6 pendiente de verificación manual) · Esfuerzo estimado: S-M · Depende de: 0047

## Objetivo

Antes de comprar un coche usado, detectar lo que la centralita delata: averías borradas hace poco (para ocultarlas), autodiagnósticos sin completar, uso con el testigo encendido y averías presentes. Mostrar el VIN para compararlo con la documentación.

## Requisitos

- **RF1** Contadores J1979 desde el último borrado: PID 30 (arranques en frío, A), 31 (km, A·256+B), 21 (km con MIL), 4D (min con MIL), 4E (min desde borrado). `NO DATA` → `null` (no soportado, gris).
- **RF2** `application/services/used_car_service.ts:evaluateUsedCar` (puro), umbrales en `USED_CAR_THRESHOLDS`:
  - borrado reciente: km < 100 o arranques < 5 → rojo; km < 500 o arranques < 20 → ámbar; si no, verde; sin datos → gris;
  - monitores incompletos ≥ 2 → ámbar;
  - MIL encendido → rojo; km o min con MIL > 0 → ámbar; sin dato → gris;
  - DTC confirmados (máx de modo 03 y nº de PID 01) → rojo; pendientes → ámbar.
  - Una `logDecision` por regla.
- **RF3** `readVin` (09 02, multi-frame de 0045): solo se muestra en pantalla. `LoggingBleBytePipe` no registra el rx de 0902/22F190/22F18C (el VIN en hex se escapaba del anonimizador de texto).
- **RF4** Sección en `HealthScreen` con veredicto, comprobaciones, VIN y `USED_CAR_DISCLAIMER`.

## Criterios de aceptación

- [x] CA1 Límites de borrado reciente (8 casos, oráculos desde las constantes).
- [x] CA2 Borrado reciente + monitores incompletos → rojo con mensaje.
- [x] CA3 Reglas de monitores y MIL; coche limpio verde con 5 decisiones.
- [x] CA4 `runUsedCarCheck` decodifica contadores y VIN; sin modo 04.
- [x] CA5 El log por petición omite el rx del VIN; la UI muestra VIN y veredicto.
- [ ] CA6 Revisión en el Ibiza y en otro coche — **verificación manual del usuario**.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 9 → **8.8/10 PASA**

## Notas de cierre (2026-11-28)

Los umbrales son criterio propio; sin datos de flota para calibrarlos. Si un rx de VIN no parsea, el warn del connector sí incluye `rawHex` (riesgo bajo, anotado).
