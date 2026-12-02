# UI step 7: visual hierarchy and density

Emulator `ddc34` (API 34, pixel_6, 1080x2400). `antes-*` (before) = release build of step 6 (ce697fb) already installed; `despues-*` (after) = release build of this branch (`scripts/build-apk.ps1 -SkipChecks`). Demo connected ("Probar sin adaptador"). The simulator starts driving after a few minutes, so on the detail sheet the value shows "—" in both versions (driving mode pauses readings).

Starting complaint: everything is compact, the sections cannot be told apart without reading.

## What changed (common)

- **Tab header** (`components/ui/ScreenHeader.tsx`): accent icon + 30 px bold title on the 5 tabs. Replaces the small mono native header.
- **Bottom bar**: one icon per tab; the active one with a filled icon, accent, bold label and a 40 px top bar; the inactive ones, outline icon and gray.
- **Type scale** (`theme/tokens.ts`): screen 30 > section 22 > card 18 bold > body 16 > secondary 14. Checked by `tokens.test.ts` (steps >= 1.2x between titles).
- **Spacing** 4/8/12/16/24/32/48: 32 between sections and 24 padding in cards.
- **Sections** (`SectionHeader`): icon + title + one line about what it contains, instead of the 14 px mono small caps.
- **"Más info"** (`MoreInfo`): disclaimers and long explanations are collapsed.
- Contrast: no color changes; `tokens.test.ts` stays green.

## Per screen

| Screen | Before | After | Changes |
|---|---|---|---|
| Home | `antes-inicio.png` | `despues-inicio.png`, `despues-inicio-desconectado.png` | "Inicio" header with the brand above it and the status on the right (bigger pill). Sections "Estado del coche", "Comprobar/Conectar" and "Datos en vivo". Without a connection, "Conectar" goes first. The fault state is in bold 16 and the title at 22. |
| Live | `antes-envivo.png` | `despues-envivo.png` | Filters in a single scrollable row (before they took up a third of the screen). Each sensor is a card with its buttons inside. Sections "Sensores", "Sin identificar" and "Más datos" (Explorer at the end). |
| Diagnostics | `antes-diagnostico.png` | `despues-diagnostico.png`, `despues-diagnostico-final.png` | Three groups with a header: Faults, Car health and Tracking and reports. Each card carries an 18 bold title, a short line and the disclaimer under "Más info". The Explorer moves to the end. |
| History | `antes-historial.png` | `despues-historial.png` | The day is a section header with its record count. Entries go in a group with separators, like a settings list. |
| Settings | `antes-ajustes.png` | `despues-ajustes.png` | Groups: Adapter (row with icon and chevron), Sensors (big figure + button + "Más info"), Recording and demo (card). "Opciones avanzadas" and "Desarrollador" are collapsed. |
| PID detail sheet (Explorer) | `antes-ficha-pid.png` | `despues-ficha-pid.png` | The current value goes big (32, mono) in its own block with its state. The technical fields go under "Detalle técnico". |

Unverified on a real device: the appearance in sunlight and with an increased system font size (manual verification by the user).
