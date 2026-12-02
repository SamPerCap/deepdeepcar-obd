# Roadmap v2 — de "muestra PIDs" a "diagnostica el coche"

Fecha: 2026-11-28. Complementa `ANDROID_MOBILE_ROADMAP.md`. Una fila = una SPEC = una sesión.

Titular: *"Sabe qué le pasa a un coche antes de comprarlo o de pasar la ITV, con un adaptador de 15 €."*

## Principios

- Solo lectura: modos 01, 02, 03, 07, 09. **Nunca** modo 04 (borrar DTC) ni escrituras UDS.
- Todo on-device y offline; lógica de diagnóstico en módulos TS puros (`core/` + `application/`), testeables sin hardware.
- Umbrales y fórmulas documentados en la SPEC (explicable, no caja negra).
- Repo privado. Publicación futura = repo nuevo limpio, sin VIN, GPS ni trazas reales.

## Orden

| # | SPEC | Qué | Depende de | Reutiliza |
|---|------|-----|------------|-----------|
| 0 | — | `/project-onboard` (no hay `PROJECT_MAP.md`) | — | — |
| 1 | 0044 | Grabación de sesiones (timestamps, JSONL en SQLite, export) + modo replay | 0 | `expo-sqlite`; formato compatible con ELM327-emulator |
| 2 | 0045 | Parser ELM327 robusto: property tests (NO DATA, SEARCHING..., multi-frame, basura BLE) | 1 (trazas como semillas) | `fast-check` |
| 3 | 0046 | Lectura DTC: modos 03/07 + freeze frame (02) + catálogo DTC offline | 2 | Lista SAE J2012 genérica (P0xxx); verificar licencia de la fuente |
| 4 | 0047 | Monitores de disponibilidad + pre-ITV (PID 01, 41, MIL) | 3 | — |
| 5 | 0048 | Revisión de coche de segunda mano (PIDs 0x30, 0x31, 0x4D, 0x4E + monitores) | 4 | — |
| 6 | 0049 | Chequeo de salud guiado (batería/alternador, termostato, fuel trims) con semáforo | 2 | `simple-statistics` |
| 7 | 0050 | Alertas en vivo (sobretemperatura, voltaje, motor frío) | 6 | notificaciones Expo |
| 8 | 0051 | Consumo instantáneo y coste del trayecto (PID 0x10 si existe, si no speed-density) | 1 | — |
| 9 | 0052 | Línea base por arranque + detección de deriva (EWMA/CUSUM, z robusto) | 1, 6 | código propio (~40 líneas) |
| 10 | 0053 | Informe exportable PDF/compartir (3-6) | 5, 6 | `expo-print` + `expo-sharing` |

## Problemas y dudas abiertas

1. **Motor exacto del Ibiza** (1.0 MPI 75/80 CV, 1.0 TSI 95/110 CV...): speed-density necesita cilindrada y si es turbo. Con turbo el error por VE será alto; validar contra repostajes reales (requiere 0044).
2. **PID 0x10 en EA211**: aunque no tenga MAF físico, la ECU puede reportarlo calculado. Confirmar con el discovery en el coche antes de diseñar 0051.
3. **Catálogo DTC**: las descripciones genéricas P0xxx son públicas, pero muchas listas en la web tienen copyright; los textos de fabricante (P1xxx VAG) son propietarios. Redactar descripciones propias.
4. **Gravedad de cada DTC** ("¿puedo seguir conduciendo?") es criterio propio: llevar descargo de responsabilidad en la UI.
5. **Pre-ITV**: la ITV española mira el MIL y los DTC por OBD en vehículos recientes; confirmar el procedimiento vigente antes de prometer "pasaría la ITV".
6. **Clones ELM327**: la SPEC 0045 debe incluir timeouts y reintentos; el Vgate es fiable, otros no.
7. **Specs en `active/` sin cerrar** (0011, 0017): decidir si se cierran o siguen parciales antes de abrir 0044.
8. **Huecos de numeración** en backlog (0041, 0042 en `completed/`?): sanity check al crear cada SPEC (§9).
9. **Persistencia de datos personales**: las trazas grabadas contienen VIN (modo 09); anonimizar al exportar desde el día 1.

## Fuera de alcance

Cuentas, nube, mapas/GPS, multi-marca curada más allá del catálogo, borrar DTC, puntuación de conducción.
