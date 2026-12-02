# UI paso 5: etapas de conexión y cuatro estados

Emulador `ddc34` (API 34, pixel_6), build **release** de esta rama (`scripts/build-apk.ps1 -Prebuild -SkipChecks`, bundle embebido). Escenarios del simulador lanzados desde Home, en «Más escenarios».

| Fichero | Qué es |
|---|---|
| `conexion-fallo-ignition_off.png`, `conexion-fallo-reintentar-ignition_off.png` | Escenario nuevo «Contacto quitado»: el adaptador responde a los AT y la ECU no contesta (UNABLE TO CONNECT). Las cuatro primeras etapas salen con ✓, «ECU detectada» con ✕ y el resto pendientes. Debajo aparecen el último paso correcto, la causa en lenguaje claro y Reintentar. |
| `conexion-etapas-healthy.png`, `conexion-etapas-weak_battery.png` | Medio segundo después de pulsar el escenario. Con el simulador la conexión dura menos que la captura, así que ya sale conectado: la tarjeta de etapas solo se ve en curso o tras un fallo. |
| `home-healthy.png` | Tras «Leer averías»: «✓ Correcto · Sin averías en la última lectura». |
| `home-weak_battery.png` | Antes de leer: averías «? No disponible» (no se muestra como correcto). Tensión de batería «! Revisar» (en reposo). |
| `home-salud-*.png` | Tarjetas de salud con icono + palabra. |
| `historial-healthy.png`, `historial-weak_battery.png` | Las filas de lectura de averías llevan su estado («✓ Correcto · Sin códigos»). Las grabaciones no tienen estado. |

No capturado: el informe PDF y el chequeo de 2 min con algún «No disponible». El simulador arranca en marcha y Salud bloquea las acciones. Esos casos están cubiertos por tests (`report_html.test.ts`, `health_check_service.test.ts`).
