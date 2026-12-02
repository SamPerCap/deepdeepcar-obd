# SPEC 0051 — Consumo instantáneo y coste del trayecto (MAF o speed-density)

Estado: active (parcial: CA6-CA7 pendientes de verificación manual) · Esfuerzo estimado: M · Depende de: 0044, 0045

## Contexto

No se sabe si el EA211 del Ibiza reporta PID 10 (caudal de aire) aunque no tenga MAF físico (roadmap, duda 2). Se implementan **las dos rutas** y se elige en tiempo de ejecución con los bitmaps de soporte de modo 01 (`01 00/20/40`, el mismo dato que usa el discovery).

## Requisitos

- **RF1** `application/services/fuel_consumption.ts` (puro):
  - `chooseFuelRoute`: PID 10 → `maf`; si no, 0B+0C+0F → `speedDensity`; si no, `null`.
  - aire speed-density = MAP·Vd·VE·(rpm/120)/(R·T), R = 287,05 J/(kg·K); `DEFAULT_ENGINE` 1,0 L, VE 0,85.
  - combustible L/h = aire/14,7·(1+trim%)·3600/745; L/100 km = L/h / km/h · 100 con velocidad ≥ 3 km/h.
  - `TripAccumulator`: trapecios para litros y km; huecos > 10 s no se integran; coste = litros × €/L.
- **RF2** `application/services/trip_service.ts`: `readSupportedPids`, `detectFuelRoute` (registra la decisión con `logDecision`), `readFuelSample` (solo los PIDs de la ruta, trims si se soportan).
- **RF3** Sección "Consumo y coste del trayecto" en `HealthScreen`: precio editable (defecto 1,60 €/L), método mostrado, consumo instantáneo, totales; una muestra (un mutex) cada 2 s con `setTimeout` encadenado; se para al pulsar, al desconectar y al desmontar. Descargo de precisión.

## Criterios de aceptación

- [x] CA1 Elección de ruta y decodificación del bitmap (ejemplo J1979).
- [x] CA2 Fórmulas: oráculo con la ley de gases; trims; no negativo; monotonía en MAP y rpm (fast-check).
- [x] CA3 Trayecto constante de 1 h: litros, km, coste y media = tasa × tiempo.
- [x] CA4 Huecos > 10 s y muestras incompletas no corrompen totales.
- [x] CA5 UI: detecta speed-density, muestra consumo y totales, Parar detiene el muestreo.
- [ ] CA6 Ruta real elegida en el Ibiza (¿PID 10?) — **verificación manual del usuario**.
- [ ] CA7 Error frente a repostajes reales (necesita cilindrada y si es turbo) — **verificación manual del usuario**.

## Dudas abiertas

- Motor exacto del Ibiza (1.0 MPI / 1.0 TSI): cambia cilindrada efectiva y VE; con turbo, speed-density con VE fija subestima. `EngineProfile` queda listo para hacerlo configurable cuando se sepa.
- El precio no se persiste entre sesiones (mejora pequeña).

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 9 · Accionabilidad 9 · Alcance 8 → **8.8/10 PASA**

## Notas de cierre (2026-11-28)

Las dos rutas están probadas con datos sintéticos; ninguna calibrada con el coche.
