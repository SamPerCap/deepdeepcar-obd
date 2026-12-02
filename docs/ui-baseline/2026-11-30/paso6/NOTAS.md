# UI paso 6: tokens de superficie y contraste

Emulador `ddc34` (API 34, pixel_6), build **release** de esta rama (`scripts/build-apk.ps1 -Prebuild -SkipChecks`). Coche de demostración («Probar sin adaptador», escenario healthy). Comparables con `../home-*.png`, `../envivo-*.png`, `../diagnostico-*.png`, `../ajustes-*.png` y `../paso5/historial-healthy.png`.

| Par | Antes | Ahora |
|---|---|---|
| `surface` / `bg` | 1,07:1 | 1,21:1 |
| `surface2` / `surface` | 1,09:1 | 1,28:1 |
| `muted` / `surface2` | 5,0:1 aprox. | 5,17:1 |
| `danger` / `surface2` (el peor estado) | - | 3,19:1 |

Valores: `bg #101419`, `surface #1f2631`, `surface2 #2e3846`, `muted #a3acb8`. Acento y estados sin cambios. Los ratios los comprueba `src/theme/tokens.test.ts`.

| Fichero | Qué es |
|---|---|
| `home-desconectado.png` | Home sin enlace. |
| `home-healthy.png`, `envivo-healthy.png`, `diagnostico-healthy.png`, `historial-healthy.png`, `ajustes-healthy.png` | Las 5 pestañas con la demo conectada. Las tarjetas se separan del fondo y las píldoras `surface2` de la tarjeta. |

Pendiente (no cambiado en este paso): texto blanco sobre `danger` en la píldora de error sigue en 3,71:1; la barra de estado del sistema sigue blanca.
