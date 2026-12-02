# Paso 3 — pestaña Historial (2026-11-30)

Emulador `ddc34`, build **release** de esta rama (`build-apk.ps1`, instalada con `adb install -r`; la APK instalada antes era release y no cargaba JS de Metro). Datos generados con el simulador: Ajustes → «Grabar sesiones» y «Modo demo» activados → Inicio → «Más escenarios» → «Testigo encendido» → «Leer averías» en Inicio y «Leer» en Diagnóstico.

| Fichero | Qué es |
|---|---|
| `historial-vacio.png` | Estado vacío con enlace a la demo/simulador (instalación sin datos) |
| `historial-lista.png` | Línea de tiempo «Hoy»: 2 lecturas de averías (Inicio y Diagnóstico) y la grabación |
| `detalle-averias*.png` | P0301/P0420 con gravedad, ECU y freeze frame; exportar PDF y borrar |
| `detalle-grabacion*.png` | Replay en 30 s (tres «+10 s»): posición, valores sincronizados y gráficas por PID |

No capturado: **chequeo de salud** e **informe PDF** en el Historial. El simulador arranca en marcha y Diagnóstico desactiva el chequeo («detén el coche»); el informe abre la hoja de compartir del sistema. Los dos se guardan y se muestran según los tests (`history_repository.test.ts`, `HistoryDetailScreen.test.tsx`), pero no se han comprobado en el dispositivo.

Observaciones: la gráfica escala el eje X por número de lecturas, no por tiempo; con lecturas irregulares no queda proporcional. «Régimen» muestra decimales (781.25 rpm).
