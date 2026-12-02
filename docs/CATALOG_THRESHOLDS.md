# Umbrales de aviso y peligro del catálogo

Fuente de verdad: el campo `thresholds` de cada entrada en `packages/mobile/src/infrastructure/obd_standard_catalog.json` y `vag_did_catalog.json`, validado con zod (`sensor_catalog_schema.ts:catalogThresholdsSchema`: límites ordenados y `basis` obligatorio). Este documento resume esos datos; si discrepan, manda el JSON.

## Cómo se clasifica una lectura

`core/value_objects/threshold_bands.ts:classifyBands`. Límites inclusivos:

- valor >= peligro alto o <= peligro bajo: **Problema**;
- valor >= aviso alto o <= aviso bajo: **Revisar**;
- dentro: **Correcto**;
- sensor sin umbrales, o sin dato: **No disponible**. Nunca «Correcto» por defecto.

La tensión del módulo de control (PID 42) no lleva números en el JSON: los toma del perfil de alternador elegido en Ajustes (`voltage_profiles.ts`, `threshold_bands.ts:voltageBands`). Convencional: 12,0 / 12,4 / 14,8 / 15,2 V. Alternador inteligente: 11,8 / 12,2 / 15,0 / 15,6 V (sin verificar en el coche).

La alerta de sobrecalentamiento (`alert_engine.ts:ALERT_THRESHOLDS.overheatC`) usa el mismo límite de peligro del PID 05; un test lo comprueba. Las tarjetas de batería y refrigerante de Inicio (`home_summary.ts:healthCardFromReading`) también leen estos umbrales.

## Tabla (peligro bajo / aviso bajo / aviso alto / peligro alto)

| Código | Sensor | Límites | Criterio |
|---|---|---|---|
| PID 05 | Temperatura refrigerante | — / — / 105 / 108 °C | Termostato de motor moderno: 85-105 °C en marcha (los mapas de gestión térmica llegan a ~105 °C en carga parcial). Desde 108 °C, sobrecalentamiento probable. Sin límite bajo: motor frío no es avería. |
| PID 06 | Short Term Fuel Trim Bank 1 | -20 / -10 / 10 / 20 % | Corrección de mezcla a corto plazo: ±10 % se considera normal en la práctica de diagnóstico; desde ±20 % la ECU está cerca de su límite de corrección (fuga de vacío, inyector, sonda). |
| PID 07 | Long Term Fuel Trim Bank 1 | -20 / -10 / 10 / 20 % | Corrección de mezcla a largo plazo: ±10 % normal; ±20 % suele coincidir con DTC P0171/P0172 (mezcla pobre/rica). |
| PID 08 | Short Term Fuel Trim Bank 2 | -20 / -10 / 10 / 20 % | Corrección de mezcla a corto plazo (banco 2): mismo criterio que el banco 1, ±10 % aviso y ±20 % peligro. |
| PID 09 | Long Term Fuel Trim Bank 2 | -20 / -10 / 10 / 20 % | Corrección de mezcla a largo plazo (banco 2): mismo criterio que el banco 1, ±10 % aviso y ±20 % peligro. |
| PID 0C | Régimen motor | — / — / 6000 / 7000 rpm | Régimen: 6000 rpm es zona alta en casi todos los gasolina de calle y 7000 rpm supera el corte de la mayoría. Un diésel corta antes (~4500-5000 rpm): para él estos límites avisan tarde, nunca en falso. |
| PID 0F | Temperatura aire admisión | — / — / 60 / 75 °C | Aire de admisión: ambiente + 10-30 °C en marcha. Más de 60 °C indica acumulación de calor (parado en caliente, intercooler); desde 75 °C la ECU recorta avance y hay riesgo de detonación. |
| PID 2F | Nivel de combustible | 5 / 12 / — / — % | Nivel de combustible: por debajo de ~12 % se enciende la reserva en la mayoría de coches; con menos de 5 % la bomba puede aspirar aire y sobrecalentarse. |
| PID 42 | Tensión del módulo de control | perfil de tensión | Tensión del módulo de control: los límites salen del perfil de alternador elegido en Ajustes (convencional o inteligente), ver core/constants/voltage_profiles.ts. |
| PID 5C | Temperatura del aceite | — / — / 130 / 140 °C | Aceite de motor: 90-120 °C normal; por encima de 130 °C el aceite convencional pierde viscosidad y desde 140 °C se degrada rápido (criterio habitual de fabricantes de lubricantes). |
| PID 3C | Temperatura catalizador B1 | — / — / 850 / 950 °C | Catalizador de tres vías: trabaja a 400-800 °C; por encima de 850 °C hay riesgo térmico (fallo de encendido, mezcla rica) y desde ~950 °C se daña el sustrato. |
| PID 3D | Temperatura catalizador B2 | — / — / 850 / 950 °C | Catalizador (banco 2, sensor 1): mismo criterio que 3C. |
| PID 3E | Temperatura catalizador B3 | — / — / 850 / 950 °C | Catalizador (banco 1, sensor 2): mismo criterio que 3C. |
| PID 3F | Temperatura catalizador B4 | — / — / 850 / 950 °C | Catalizador (banco 2, sensor 2): mismo criterio que 3C. |
| DID 0093 | Presión Refrigerante HVAC | — / — / 18 / 25 bar | Presión de alta del circuito HVAC (R1234yf): 10-18 bar en funcionamiento normal; más de 25 bar indica condensador obstruido o exceso de carga. Mismos límites que el gauge previo a SPEC 0032. |

## Sin umbrales a propósito

Estos PIDs muestran «No disponible» como estado porque no hay un criterio genérico que valga para cualquier coche:

- **Carga calculada (04)** y **acelerador (11)**: el 100 % a fondo es normal; un valor alto solo es anómalo en contexto (ralentí), que el catálogo no conoce.
- **Velocidad (0D)**, **MAF (10)**, **presión de admisión (0B, 43)**, **presión de combustible y rail (0A, 22, 23, 47)**: dependen del motor y del régimen.
- **Temperatura ambiente (46)** y **presión barométrica (33)**: son del entorno, no del coche.
- **Sondas lambda (14-1B, 24-2B)**: oscilan por diseño; su diagnóstico es el de los monitores (PID 01/41), no un umbral fijo.
- **Avance de encendido (0E)**, contadores, tiempos y flags: no son medidas de salud.
