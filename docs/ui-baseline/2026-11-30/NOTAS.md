# Línea base visual de la UI — 2026-11-30

Capturas de la UI actual (commit `fb3f641`) antes de la evolución de UI: navegación por intención, Historial/Explorador, etapas de conexión y tokens.

## Cómo se sacaron

- Emulador: AVD `ddc34`, `system-images;android-34;google_apis;x86_64`, perfil `pixel_6` (1080x2400, 420 dpi), aceleración WHPX.
- App: build debug de `.\scripts\dev.ps1 -Avd ddc34`. Metro se arrancó aparte con `--clear`, porque la caché compartida resolvía `@react-native/js-polyfills` en el `node_modules` del checkout principal y el bundle fallaba. En el menú de desarrollo se desactivó **JS Dev Mode** (`__DEV__ = false`). Así no sale el LogBox: con el simulador conectado emite cientos de `readCode failed ... Request Out Of Range` y tapaba la barra de pestañas.
- En cada escenario: forzar cierre, abrir la app, Home → «Más escenarios» → escenario → «Leer averías» → recorrer las pantallas. Captura con `adb exec-out screencap -p`.
- El simulador arranca **en marcha** (velocidad > 0). Por eso Salud muestra «En marcha: detén el coche para usar esto» y desactiva sus acciones, y En vivo entra en «Modo conducción». En los tres escenarios se ve así; no es un fallo de la captura.

## Ficheros

`<pantalla>-<escenario>.png`; escenarios `healthy`, `mil_on` y `weak_battery`, más `home-desconectado.png`.

| Pantalla | Fichero | Qué es |
|---|---|---|
| Home | `home-*` | Arriba, tras «Leer averías» |
| Home (widgets) | `home-widgets-*` | Home desplazada: batería, refrigerante y widgets anclados |
| Diagnóstico | `diagnostico-*` | Salud → tarjeta «Averías (DTC)» tras pulsar «Leer» |
| Salud | `salud-*` | Salud desplazada: chequeo, consumo, deriva, PDF |
| En vivo | `envivo-*`, `envivo-scroll-*` | Telemetría avanzada (modo conducción) |
| Dashboard | `dashboard-*` | Detalle de un widget anclado («Presión Refrigerante HVAC») |
| Ajustes | `ajustes-*` | Ajustes, arriba |
| Grabaciones | `grabaciones-*` | Sección «Grabación y demo» de Ajustes. Cabe en la misma vista, así que es casi idéntica a `ajustes-*`. «Grabar sesiones» está apagado, por lo que sale «Sin grabaciones». |

Diagnóstico Bluetooth y Registros (enlaces de desarrollo en Ajustes) no se capturaron.

## Contraste de las superficies

Ratios WCAG calculados con los tokens de `theme/tokens.ts`:

| Par | Ratio |
|---|---|
| `surface` / `bg` | **1,07:1** |
| `surface2` / `surface` | **1,09:1** |
| `surface2` / `bg` | 1,16:1 |
| `muted` / `surface` | 5,82:1 |
| `fg` / `surface` | 15,28:1 |
| `accent` / `surface` | 10,39:1 |
| `danger` / `surface` | 5,06:1 |
| blanco / `danger` (píldora de error) | **3,71:1** |

- Las tarjetas casi no se separan del fondo. Lo que las delimita es el borde `rgba(255,255,255,0.16)`. Se nota sobre todo en `home-widgets-*`: las tarjetas grandes de widgets anclados sin dato son bloques casi negros de unos 450 px de alto, con un punto gris y un guion.
- `surface2` (la píldora «Identificación» de Home y las píldoras de estado) apenas se distingue de `surface`.
- En `envivo-*` todas las tarjetas tienen el mismo tono plano y el texto gris centrado. Ninguna jerarquía destaca el valor.
- `dashboard-*`: la píldora roja «Lectura fuera de límites o sin datos» lleva texto blanco pequeño sobre `danger`, a 3,71:1. No llega al 4,5:1 que pide el texto normal.
- El botón principal de Home («Leer averías», con `accentDim` y borde acento) sí destaca. Los secundarios se confunden con las tarjetas informativas, porque tienen la misma superficie y el mismo borde.

## Tamaños de texto

- Los tokens fijan un mínimo de `caption` 14, pero en `screens/` y `components/` (sin tests) hay 31 `fontSize` literales por debajo de 14: 2 de 10, 11 de 11, 5 de 12 y 13 de 13. Están en SettingsScreen, TelemetryAdvancedScreen, HomeScreen, AppHeader, HealthCard, TelemetryWidgetCard, TelemetryWidgetGrid, VehicleInfoCard, ThemedDialog, DevicesScreen, LogsScreen y DiagnosticProbeScreen.
- `salud-*` y `diagnostico-*`: los avisos en cursiva gris («Orientativo…», «La gravedad es una orientación…», «Estimación…») son párrafos largos en letra pequeña y `muted`. Es justo el texto que matiza el resultado. A simple vista, rondan los 12-13 sp (sin verificar).
- `ajustes-*`: textos auxiliares pequeños («Se aplica a partir de la próxima conexión», «Sin grabaciones», «En marcha: detén el coche…»). Debajo queda media pantalla vacía.
- Cabecera de Home: el subtítulo «TELEMETRÍA OBD» en versalitas espaciadas y las píldoras «DEMO» / «Conectado · OBD-II» son pequeños para la información que dan (estado de enlace).
- Los valores grandes (14.2 V, 64 °C en Home; títulos de tarjeta) se leen bien.
- En `envivo-*` el valor que falta («—») sale al mismo tamaño que tendría uno real y la unidad va al lado («— bar», «— mA», «— boolean»).

## Dónde «sin dato» parece «bien»

1. **`envivo-*` y `home-widgets-*`, «Anclado ✓»**: la marca en color acento junto a un widget **sin lectura** se lee como «todo correcto». Ninguna etiqueta dice «No disponible»; solo un guion y un punto gris.
2. **`diagnostico-mil_on`**: en Salud, la tarjeta «Averías (DTC)» no muestra nada. «Leer» está desactivado porque el coche está en marcha. En cambio, Home (`home-mil_on`) dice «Problema · 1 avería confirmada · Testigo de motor encendido. Además, 1 pendiente.» Quien entre a Salud ve una tarjeta limpia y sin estado «sin leer», que parece «sin averías». En la primera pasada de `healthy` sí salió «No hay averías registradas ni pendientes», así que el texto depende del momento en que se pulse.
3. **`home-weak_battery`**: «Tensión de batería **OK**», 13.4 V en verde. Con el motor en marcha puede ser correcto, pero el escenario promete «alerta de tensión» y la tensión en reposo baja no aparece en ninguna parte. Quien abra la app en este escenario solo ve «OK».
4. **Temperatura del refrigerante «OK»** a 38-39 °C con el motor frío (`home-widgets-*`): «OK» en verde para un motor que aún no está a temperatura de servicio. Se puede discutir, pero el verde aquí transmite «bien» sin matices.
5. **Inconsistencia en el sentido contrario, `dashboard-*`**: el mismo PID que la centralita no soporta (en el log, `Request Out Of Range`) sale como **«Estado: Error»** con una píldora roja en el Dashboard, y como punto gris neutro en Home. «No soportado», «sin dato todavía» y «error» no se distinguen.
6. **`home-*`, «Vehículo sin identificar»** tras «Leer averías» (cuyo subtítulo promete «VIN en unos segundos»). Es neutro, pero no dice si el VIN se intentó leer y falló o si no se leyó.
7. **`ajustes-*`, «Sin grabaciones»** en `muted`, sin explicar que «Grabar sesiones» está apagado (el interruptor está justo encima, pero no se relacionan).

## Otras observaciones

- Pantallas apiladas (Salud, En vivo, Ajustes, Dashboard): la barra inferior de pestañas desaparece y solo queda volver atrás. Con «back» desde Home se sale de la app.
- La barra de estado del sistema sale **blanca** sobre una app oscura (franja superior de todas las capturas).
- El modo conducción de En vivo («solo lo esencial») muestra solo los tres widgets HVAC anclados, y los tres sin dato. Lo «esencial» sale vacío mientras Home sí tiene batería y refrigerante.
