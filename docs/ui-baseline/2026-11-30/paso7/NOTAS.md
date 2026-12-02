# UI paso 7: jerarquía visual y densidad

Emulador `ddc34` (API 34, pixel_6, 1080x2400). `antes-*` = build release de paso 6 (ce697fb) ya instalada; `despues-*` = build release de esta rama (`scripts/build-apk.ps1 -SkipChecks`). Demo conectada («Probar sin adaptador»). El simulador entra en marcha a los pocos minutos, así que en la ficha el valor sale «—» en las dos versiones (modo conducción pausa las lecturas).

Queja de partida: todo compacto, las secciones no se distinguen sin leer.

## Qué cambió (común)

- **Cabecera de pestaña** (`components/ui/ScreenHeader.tsx`): icono de acento + título de 30 px en negrita en las 5 pestañas. Sustituye la cabecera nativa en mono pequeña.
- **Barra inferior**: icono por pestaña; la activa con icono relleno, acento, etiqueta en negrita y barra superior de 40 px; las inactivas, icono de contorno y gris.
- **Escala tipográfica** (`theme/tokens.ts`): pantalla 30 > sección 22 > tarjeta 18 negrita > cuerpo 16 > secundario 14. Lo comprueba `tokens.test.ts` (saltos >= 1,2x entre títulos).
- **Espaciado** 4/8/12/16/24/32/48: 32 entre secciones y 24 de padding en tarjetas.
- **Secciones** (`SectionHeader`): icono + título + una línea de qué contiene, en lugar de las versalitas mono de 14 px.
- **«Más info»** (`MoreInfo`): los descargos y las explicaciones largas quedan plegados.
- Contraste: no cambia ningún color; `tokens.test.ts` sigue en verde.

## Por pantalla

| Pantalla | Antes | Después | Cambios |
|---|---|---|---|
| Inicio | `antes-inicio.png` | `despues-inicio.png`, `despues-inicio-desconectado.png` | Cabecera «Inicio» con la marca encima y el estado a la derecha (pill más grande). Secciones «Estado del coche», «Comprobar/Conectar» y «Datos en vivo». Sin conexión, «Conectar» va primero. El estado de averías va en negrita de 16 y el título en 22. |
| En vivo | `antes-envivo.png` | `despues-envivo.png` | Filtros en una sola fila desplazable (antes ocupaban un tercio de la pantalla). Cada sensor es una tarjeta con sus botones dentro. Secciones «Sensores», «Sin identificar» y «Más datos» (Explorador al final). |
| Diagnóstico | `antes-diagnostico.png` | `despues-diagnostico.png`, `despues-diagnostico-final.png` | Tres grupos con cabecera: Averías, Salud del coche y Seguimiento e informes. Cada tarjeta lleva un título de 18 en negrita, una línea corta y el descargo en «Más info». El Explorador pasa al final. |
| Historial | `antes-historial.png` | `despues-historial.png` | El día es una cabecera de sección con su número de registros. Las entradas van en un grupo con separadores, como una lista de ajustes. |
| Ajustes | `antes-ajustes.png` | `despues-ajustes.png` | Grupos: Adaptador (fila con icono y chevron), Sensores (cifra grande + botón + «Más info»), Grabación y demo (tarjeta). «Opciones avanzadas» y «Desarrollador» van plegados. |
| Ficha de PID (Explorador) | `antes-ficha-pid.png` | `despues-ficha-pid.png` | El valor actual va grande (32, mono) en un bloque propio con su estado. Los campos técnicos van bajo «Detalle técnico». |

Sin verificar en dispositivo real: el aspecto al sol y con tamaño de fuente del sistema aumentado (verificación manual del usuario).
