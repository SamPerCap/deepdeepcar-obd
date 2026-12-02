# UI step 6: surface tokens and contrast

Emulator `ddc34` (API 34, pixel_6), **release** build of this branch (`scripts/build-apk.ps1 -Prebuild -SkipChecks`). Demo car ("Probar sin adaptador", healthy scenario). Comparable with `../home-*.png`, `../envivo-*.png`, `../diagnostico-*.png`, `../ajustes-*.png` and `../paso5/historial-healthy.png`.

| Pair | Before | Now |
|---|---|---|
| `surface` / `bg` | 1.07:1 | 1.21:1 |
| `surface2` / `surface` | 1.09:1 | 1.28:1 |
| `muted` / `surface2` | approx. 5.0:1 | 5.17:1 |
| `danger` / `surface2` (the worst state) | - | 3.19:1 |

Values: `bg #101419`, `surface #1f2631`, `surface2 #2e3846`, `muted #a3acb8`. Accent and states unchanged. The ratios are checked by `src/theme/tokens.test.ts`.

| File | What it is |
|---|---|
| `home-desconectado.png` | Home without a link. |
| `home-healthy.png`, `envivo-healthy.png`, `diagnostico-healthy.png`, `historial-healthy.png`, `ajustes-healthy.png` | The 5 tabs with the demo connected. The cards separate from the background and the `surface2` pills from the card. |

Pending (not changed in this step): white text on `danger` in the error pill is still at 3.71:1; the system status bar is still white.
