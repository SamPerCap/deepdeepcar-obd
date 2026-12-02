# Paso 2 — navegación con 5 pestañas (2026-11-30)

Emulador AVD `ddc34` (como en la línea base), APK **release** de `.\scripts\build-apk.ps1 -SkipChecks` (JS empaquetado, sin Metro ni LogBox). Escenario `mil_on` del simulador: Inicio → «Más escenarios» → «Testigo encendido», luego Diagnóstico → «Leer».

| Fichero | Pestaña |
|---|---|
| `1-inicio.png` | Inicio, conectado tras volver desde Ajustes (la sesión se conserva al cambiar de pestaña) |
| `2-envivo.png` | En vivo (TelemetryAdvanced; el detalle Dashboard se apila encima) |
| `3-diagnostico.png` | Diagnóstico: grupo «Averías» con P0301/P0420 leídas, parado; debajo «Salud del coche» |
| `4-historial.png` | Historial: estado vacío (lo construye el paso 3) |
| `5-ajustes.png`, `5-ajustes-desarrollador.png` | Ajustes: Dispositivos arriba, grabación/demo, «Desarrollador» con Registros y Diagnóstico BLE |

Cambios respecto a la línea base que se ven aquí:

- El simulador arranca **parado** (180 s al ralentí, `vehicle_model.ts:PARKED_IDLE_S`) y luego conduce: «Leer» y «Empezar» ya no salen deshabilitados al conectar.
- Tras NRC 0x31 o NO DATA un PID/DID deja de pedirse al bus durante la sesión (`sensor_reader.ts:isUnsupportedResponse`).

Sin verificar en el emulador: la entrada en modo conducción pasados los 180 s (cubierta por tests de `driving_mode` y `TelemetryAdvancedScreen`).
