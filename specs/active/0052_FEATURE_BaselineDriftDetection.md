# SPEC 0052 — Línea base por arranque y detección de deriva (z robusto + CUSUM)

Estado: active (parcial: CA6 pendiente de verificación manual) · Esfuerzo estimado: S-M · Depende de: 0044, 0049

## Objetivo

Detectar que algo empeora poco a poco (batería que pierde carga, mezcla que se va empobreciendo, motor que ya no llega a temperatura) comparando cada chequeo con los del propio coche, no con umbrales genéricos.

## Requisitos

- **RF1** Cada chequeo de salud (0049) guarda un punto por métrica medida y no gris: `restVoltage`, `chargeVoltage`, `fuelTrim`, `warmCoolantMax` (tabla `health_baselines`, `SCHEMA_VERSION` 3). Máx 200 puntos por métrica; la purga se llama solo desde `saveBaselinePoints` (§36).
- **RF2** `application/services/drift_detection.ts:analyzeDrift` (propio, ~40 líneas; `simple-statistics` para mediana/MAD):
  - línea base = primeros min(10, n−1) puntos (≥ 5; si no, gris);
  - escala = max(1,4826·MAD, `MIN_SCALE` por métrica) para que una línea base plana no dispare por ruido;
  - z robusto del último: |z| ≥ 3,5 rojo, ≥ 2,5 ámbar;
  - CUSUM bilateral (k = 0,5, h = 5) sobre los z posteriores a la línea base → deriva sostenida, ámbar;
  - mensaje con dirección (al alza / a la baja).
- **RF3** Sección "Evolución (deriva)" en `HealthScreen`, funciona sin conexión.

## Criterios de aceptación

- [x] CA1 CUSUM = definición recursiva (fast-check).
- [x] CA2 Gris sin puntos; verde dentro; ámbar y rojo en umbral (oráculo desde mediana/MAD reales).
- [x] CA3 Deriva lenta con z < 2,5 detectada por CUSUM.
- [x] CA4 Serie constante nunca alarma (fast-check); escala mínima.
- [x] CA5 Repositorio: puntos de un chequeo, INSERT + purga, carga agrupada y resiliente; UI analiza sin conexión.
- [ ] CA6 Utilidad real tras varias semanas de chequeos — **verificación manual del usuario**.

## Dudas

- "Por arranque": la línea base se alimenta de chequeos guiados, no de cada arranque automático (requeriría muestreo en segundo plano al conectar). Si se quiere automático, el `AlertMonitor` (0050) ya muestrea 05/42/0C y podría guardar un resumen por sesión.

Prompt-score: Claridad 8 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 9 → **8.6/10 PASA**

## Notas de cierre (2026-11-28)

Sin datos reales para calibrar k/h ni `MIN_SCALE`; valores estándar de control estadístico de procesos.
