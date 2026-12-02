# UI paso 8: graficas e indicadores

## Inventario (antes de tocar nada, commit 8a619fb)

Solo dos componentes dibujan con `react-native-svg`: `components/Gauge.tsx` y `components/LineChart.tsx`. Las barras de `HealthCard` son `View` con ancho en %, no SVG. La deriva y las tendencias de Salud/Historial son texto (no hay grafica).

| Grafica | Donde | Que falla |
|---|---|---|
| `Gauge` | `TelemetryWidgetCard` (vizKind gauge), `DashboardScreen` (LinearView) | Solo hub + aguja: no hay arco de pista, ni zonas de aviso/peligro (los `thresholds` del catalogo no llegan al componente), ni etiquetas de min/max. El valor se imprime sin redondear (`12.345678 bar`) y en 20 px, por debajo de `typography.value`. Ancho fijo de 200 px. |
| `LineChart` widget | `TelemetryWidgetCard` (vizKind line), 300x120 | Escala fija `meta.min..meta.max` (p. ej. 0..16383 rpm): la linea queda plana pegada al fondo. Sin rejilla, ejes, unidad ni min/max. Polilinea recta de 2 px, sin relleno. Con 1 punto no dibuja nada (el usuario no sabe si hay dato). NaN en el buffer produce `NaN` en `points` del SVG. |
| `LineChart` Dashboard | `DashboardScreen` LinearView | Igual que arriba; ademas con `sensor.max` ausente (`max=0`, `min=0`) toda la linea se dibuja en el borde superior. |
| `LineChart` ampliada | `TelemetryAdvancedScreen` modal, 340x260 | Grafica grande sin un solo eje ni marca: no se puede leer ningun valor. |
| `LineChart` replay | `RecordingReplay` (Historial), 300x80 | `pointsUntil` estira lo reproducido a todo el ancho: el eje X cambia de escala en cada tick. Ignora los tiempos (`tMs`): un hueco de la grabacion se dibuja como una recta que lo cruza. Escala Y min/max exacta sin margen (la linea toca los bordes). Sin cursor ni lectura al tocar. |

Comun: el SVG entero se recrea en cada lectura (1-5 Hz) sin memoizacion; sin estados (sin datos / un punto / fuera de rango).

## Que cambio

- `lib/chart_scale.ts`: marcas 1/2/5 x 10^n, dominio con margen y bordes redondos, histeresis (solo cambia si el dato se sale o si ocuparia menos de la mitad), sin eje negativo para datos no negativos, formateo de marcas, valores y hora.
- `lib/chart_path.ts`: tramos cortados por NaN o por hueco temporal (> 3x la mediana del intervalo, con suelo del 4 % del ancho), curva monotona sin overshoot, relleno, reduccion min/max que conserva picos y huecos, busqueda del punto mas cercano.
- `lib/gauge_geometry.ts`: arcos, zonas de umbral y estado del valor.
- `LineChart`: eje Y con unidad, rejilla `border`, degradado bajo la linea, «Esperando datos», un punto como marca, umbrales discontinuos, fila mín/máx, cursor con valor y hora al tocar, `React.memo` y rejilla memoizada por dominio.
- `Gauge`: pista redondeada, anillo de zonas de aviso/peligro, arco de valor del color de su zona (nace en 0 si el rango tiene signo), etiquetas min/max, valor a 32 con unidad, valor real aunque este fuera de rango.
- Inicio ahora acumula historial para los widgets de linea (`hooks/useReadingHistory.ts`, ventana de 60); antes salia vacio.
- Replay: serie completa con eje X fijo [0, duracion], lo reproducido en acento y el resto atenuado; tocar muestra valor y hora.

## Capturas (emulador ddc34, build release de la rama)

| Fichero | Escenario | Que se ve |
|---|---|---|
| `inicio-gauge-sindato-healthy.png` | healthy | Gauge sin dato: pista y «—», sin aguja |
| `inicio-gauge-healthy.png`, `inicio-linea-healthy.png` | healthy | Gauge con arco de valor; linea con marcas 70/80/90, degradado y mín/máx |
| `inicio-gauge-consigno-ANTES-fix.png` | overheating | Defecto encontrado: trim -100..99 con arco desde -100 (corregido: nace en 0) |
| `dashboard-overheating.png`, `dashboard-cursor-ANTES-fix.png` | overheating | Dashboard; antes del fix el valor de 3 cifras pisaba la etiqueta 215 y la caja del cursor tapaba el punto (corregidos) |
| `historial-replay-ANTES-fix-eje.png`, `historial-replay-ANTES-fix-huecos.png` | grabacion | Defectos: velocidad 0..50 con eje -100..100; lecturas iniciales sueltas como puntos (corregidos) |
| `historial-replay-overheating.png` | grabacion | Replay final: tramo reproducido, cursor, ejes de tiempo |
| `inicio-widgets-overheating.png` | overheating | Final: valor del gauge bajo las etiquetas, marca de 0 en el trim |

## Sin pulir

- En vivo en modo conduccion no tiene graficas (decision previa); el modal ampliado de En vivo no se ha visto en el emulador porque el simulador entra en marcha (sin verificar).
- Las series de widgets no llevan tiempo (`number[]`): un corte de conexion se dibuja como un tramo continuo (ver el salto 90 -> 60 °C en `inicio-widgets-overheating.png`, que viene del historial de la sesion anterior).
- El catalogo solo trae umbrales para `IDE00193`; el refrigerante a 108 °C sale «Estado: OK» y sin zonas. Es dato de catalogo, no de la grafica.
- Dashboard repite el valor (gauge + texto `sensor-value`).
- Con alturas de 120 px y rangos como 50..100 solo salen 2 marcas.
- Rendimiento a 5 Hz medido solo por diseno (memo), no con perfilador.

## Restos corregidos (2026-11-30, rama de restos)

- **Umbrales**: el estado de una lectura sale del campo `thresholds` del catalogo (criterios en `docs/CATALOG_THRESHOLDS.md`); sin umbrales es «No disponible», nunca «Correcto». Refrigerante: Revisar desde 105 °C, Problema desde 108 °C (Dashboard, tarjeta de Inicio y alerta de sobrecalentamiento, que paso de 110 a 108). PID 42 usa el perfil de alternador.
- **Huecos en widgets**: las series de Inicio y En vivo llevan hora de llegada (`useReadingHistory`); un corte se dibuja como hueco.
- **Dashboard**: el valor solo lo pinta el gauge (fuera `sensor-value`).
- **Marcas**: `niceTicks` garantiza al menos 3 (`MIN_TICKS`).
- **Modal de En vivo**: verificado con el simulador parado. Defecto encontrado y corregido: «Cerrar» ocupaba todo el alto del modal (`envivo-modal-cerrar-ANTES-fix.png`); final en `envivo-modal-parado-overheating.png`.
- `dashboard-refrigerante-112-problema.png`: overheating a 112 °C, «Estado: Problema», banner y la alerta salto a 108 °C.

Siguen sin pulir: el Dashboard no lleva tiempo en su serie (la siembra de disco no filtra por sensor, ver abajo); la linea de umbral del LineChart toma el color de la zona que termina en ese limite (a 108 sale ambar); rendimiento a 5 Hz sin perfilador.
