# SPEC 0049 — Chequeo de salud guiado (batería, alternador, termostato, fuel trims)

Estado: active (parcial: CA7 pendiente de verificación manual) · Esfuerzo estimado: M · Depende de: 0045, 0054

## Objetivo

Un chequeo de ~60 s que cualquiera pueda hacer en un parking: contacto sin arrancar, arrancar, ralentí. Semáforo por subsistema con el valor medido y el porqué.

## Requisitos

- **RF1** Muestra (`HealthSample`): PID 0C rpm, 42 tensión del módulo, 05 refrigerante, 06/07 STFT/LTFT banco 1, 1F tiempo desde arranque. Un PID que da `NO DATA` no se vuelve a pedir en ese chequeo.
- **RF2** `application/services/health_check_service.ts:evaluateHealth` (puro, `simple-statistics`), umbrales en `HEALTH_THRESHOLDS`:
  - batería en reposo (rpm = 0): mediana ≥ 12,4 V verde, ≥ 12,0 ámbar, si no rojo;
  - carga (rpm ≥ 500): mediana 13,5-14,8 V verde, 13,0-15,0 ámbar, si no rojo;
  - termostato: máx ≥ 110 °C rojo (sobrecalentamiento); ≥ 80 verde; si < 80 y marcha < 600 s gris (repetir en caliente); ≥ 75 ámbar; si no rojo;
  - fuel trims (refrigerante ≥ 70 °C y rpm ≥ 500): |media(STFT+LTFT)| ≤ 10 % verde, ≤ 20 % ámbar, si no rojo, con dirección (pobre/rica);
  - < 3 muestras válidas → gris. Una `logDecision` por regla.
- **RF3** `collectHealthSamples(count, interval, deps)`: **una toma del mutex por muestra** (la telemetría en vivo se intercala, §44); cancelable.
- **RF4** Sección en `HealthScreen` con instrucciones, progreso, resultado y descargo; al desmontar se cancela el bucle y se limpian los `setTimeout` pendientes (§12).

## Criterios de aceptación

- [x] CA1 Límites de batería y carga (oráculos desde las constantes ± ε).
- [x] CA2 Mediana robusta a un pico aislado; < minSamples → gris.
- [x] CA3 Termostato: verde, gris por poco tiempo, ámbar/rojo tras 600 s, sobrecalentamiento.
- [x] CA4 Fuel trims: propiedad (fast-check) semáforo = f(|media|); motor frío no cuenta.
- [x] CA5 Muestreo: fórmulas J1979, una llamada al mutex por muestra, NO DATA pedido una vez, cancelación.
- [x] CA6 UI: 60 muestras con timers falsos → resultado; desmontar a mitad no sigue muestreando.
- [ ] CA7 Chequeo real en el Ibiza en frío y en caliente — **verificación manual del usuario**.

## Dudas

- El EA211 puede no reportar PID 42 (tensión del módulo); entonces batería/carga salen grises. Alternativa: `ATRV` (tensión en el pin 16 del adaptador), no implementada para no mezclar AT en la cola de lectura — decidir tras ver el discovery.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 8 → **8.6/10 PASA**

## Notas de cierre (2026-11-28)

`simple-statistics` (mediana/media) funciona en Jest sin transformar. Umbrales genéricos de gasolina 12 V; sin calibrar con el coche.
