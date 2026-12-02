# SPEC 0047 — Monitores de disponibilidad y comprobación pre-ITV

Estado: active (parcial: CA6 pendiente de verificación manual) · Esfuerzo estimado: S-M · Depende de: 0046

## Objetivo

Decir, antes de ir a la ITV, si lo que la estación puede leer por OBD (testigo MIL, averías, autodiagnósticos) está en orden, con un semáforo explicable y descargo.

## Requisitos

- **RF1** `core/value_objects/readiness.ts:decodeReadiness(data, sinceClear)` según J1979 (PID 01/41): MIL, nº DTC, encendido por compresión, monitores continuos (B) y no continuos (C soportado, D incompleto) con tabla de gasolina o diésel. Solo se devuelven los soportados. `encodeReadiness` como inversa para tests.
- **RF2** `application/services/pre_itv_service.ts:evaluatePreItv` (regla pura):
  - MIL encendido → rojo; DTC confirmados > 0 → rojo; DTC pendientes > 0 → ámbar;
  - monitores incompletos > `MAX_INCOMPLETE_MONITORS` (= 0) → ámbar, con la lista y el consejo de conducir 2-3 días;
  - sin monitores informados → gris (no penaliza);
  - veredicto = peor semáforo. Cada regla emite `logDecision` (medido, umbral, resultado).
- **RF3** `runPreItv(requester)`: PID 01 + `readDtcReport`, dentro de `withTransport`.
- **RF4** Sección "Pre-ITV" en `HealthScreen` con veredicto, comprobaciones y `PRE_ITV_DISCLAIMER`.

## Criterios de aceptación

- [x] CA1 Round-trip encode→decode para cualquier combinación de monitores gasolina/diésel (fast-check).
- [x] CA2 PID 41 no expone MIL/nº DTC; datos cortos lanzan.
- [x] CA3 Tabla de decisión (6 casos) y 4 `logDecision` por evaluación.
- [x] CA4 `runPreItv` lee 0101 + DTC y nunca envía modo 04.
- [x] CA5 UI muestra veredicto y descargo.
- [ ] CA6 Comprobación en el Ibiza real tras un trayecto — **verificación manual del usuario**.

## Dudas abiertas

- Criterio de la ITV española sobre monitores incompletos sin confirmar (roadmap, duda 5): por eso `MAX_INCOMPLETE_MONITORS = 0` y el resultado es ámbar, no rojo.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 9 → **8.8/10 PASA**

## Notas de cierre (2026-11-28)

Implementado sin dependencias nuevas. El umbral de monitores es configurable en una constante para ajustarlo cuando se confirme el procedimiento.
