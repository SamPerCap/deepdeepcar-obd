# Guía rápida: capturar y exportar logs en una prueba con el coche

Para pruebas con el Vgate conectado al Ibiza (o a cualquier coche). Objetivo: que cualquier fallo llegue con su contexto (cuándo, qué petición, qué respondió la ECU).

## Antes de salir

1. **Ajustes → Grabación de sesiones: activada** (SPEC 0044). Así cada conexión guarda la traza ELM327 completa (tx/rx con tiempos) y los logs llevan su `sessionId`.
2. Opcional: borra trazas viejas desde Ajustes para que la exportación coja la de hoy (se exporta la **última** grabación).

## Durante la prueba

- Conecta, y usa la app con normalidad: Home, Telemetría, **Salud del coche** (averías, pre-ITV, segunda mano, chequeo, trayecto).
- Si algo falla, **apunta la hora aproximada y qué estabas haciendo** (pantalla y botón). Los logs tienen marca de tiempo; con eso se encuentra el punto exacto.
- No hace falta reproducirlo dos veces: cada petición queda registrada (`elm327_io`, `#requestId`, texto enviado y recibido, duración), y también los timeouts, reintentos (`retrying request`), respuestas no parseables (con `rawHex`), rechazos de validación (`schema validation failed`), decisiones de diagnóstico (`decision …`: regla, valor medido, umbral, resultado) y errores no capturados (`global`).

## Al terminar

1. Menú → **Registros**. Filtra por `Error`/`Warn` para ver de un vistazo qué ha fallado.
2. Pulsa **Exportar diagnóstico**: genera un único `ddc-bundle-<ts>.json` con:
   - todos los logs retenidos (hasta 20 000 filas o 3 días), en orden cronológico;
   - la última grabación de sesión (traza `ddc-trace`).
   Todo **anonimizado**: VIN y número de serie de la ECU enmascarados, MAC del adaptador eliminada, sin hora absoluta en la traza. La respuesta del VIN ni siquiera se escribe en el log por petición.
3. Compártelo por la hoja de Android (correo, Drive, Telegram…) junto con tus notas de hora/acción.

## Qué mirar en el fichero

- `logs[].meta.sessionId` agrupa todo lo de una conexión; `meta.connection` dice el estado (connecting/connected/idle).
- `tag: "elm327_io"` + `meta.requestId`: secuencia exacta de peticiones. Un `warn` con `error: "TimeoutError"` seguido de `retrying request` es un timeout recuperado; si no hay respuesta posterior, la petición falló.
- `tag: "elm327_connector"`, `response rejected by codec`: la ECU/adaptador respondió algo que no se pudo interpretar; `rawText` muestra lo que llegó.
- `trace.trace.frames`: los mismos bytes con `tMs` relativo, reproducibles en modo demo/replay.

## Si la app se cierra sola

El error queda registrado como `fatal uncaught error` antes del cierre (si el proceso llega a escribirlo). Vuelve a abrir la app, ve a Registros y exporta igual.


## Probar sin coche ni adaptador: simulador de ECU

Ajustes → «Modo demo» activado → «Simulador de ECU». Cada botón conecta a una ECU simulada (motor 1.0 TSI, speed-density, sin MAF) que recorre en bucle un ciclo de 5 minutos (ralentí, ciudad, carretera con turbo). Los primeros 4 s el motor está parado con el contacto puesto y en el segundo 4 arranca, para probar la tensión en reposo y la caída al arrancar.

| Escenario | Qué debe mostrar la app |
|---|---|
| Coche sano | Todo en verde, sin averías |
| Toma de aire | LTFT ~+14 %, P0171 pendiente |
| Batería débil | ~11,9 V en reposo, caída fuerte al arrancar, alerta de tensión |
| Sobretemperatura | Refrigerante hasta ~112 °C, alerta |
| Códigos borrados hace poco | Segunda mano en rojo (monitores incompletos, 12 km desde el borrado) |
| Testigo encendido | P0301 confirmada + freeze frame, P0420 pendiente, MIL |

Con «Grabar sesiones» activado también se graba la sesión simulada. Límites: los valores son plausibles pero no están calibrados contra el coche real, y los DIDs de fabricante (UDS 0x22) responden siempre `7F 22 31`. En los logs, el simulador aparece con el módulo `sim_ecu`, con cada petición y su respuesta.
