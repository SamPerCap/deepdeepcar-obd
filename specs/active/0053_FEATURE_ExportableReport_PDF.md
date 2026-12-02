# SPEC 0053 — Informe exportable en PDF (pre-ITV, segunda mano, DTC, salud, evolución)

Estado: active (parcial: CA5 pendiente de verificación manual) · Esfuerzo estimado: S-M · Depende de: 0046-0049, 0052 · Librerías: `expo-print` ~12.4, `expo-sharing` ~11.5 (SDK 49)

## Objetivo

Un PDF que el usuario pueda enseñar al vendedor, al taller o guardar antes de la ITV, con lo comprobado en la sesión y los mismos descargos que la app.

## Requisitos

- **RF1** `store/health_report_store.ts` (zustand, en memoria): cada sección de `HealthScreen` guarda su último resultado al terminar (aunque la pantalla se haya cerrado).
- **RF2** `lib/report_html.ts:buildReportHtml` (puro): solo las secciones realizadas; semáforos; todo texto variable escapado (`escapeHtml`); descargo por sección y general; fecha sin hora; VIN parcial (`maskVin`: 3 primeros + 4 últimos).
- **RF3** `services/report_export.ts:exportHealthReport`: `Print.printToFileAsync({html})` + `Sharing.shareAsync` (PDF). Sin contenido → error explicativo.
- **RF4** Sección "Informe PDF" en `HealthScreen`.

## Criterios de aceptación

- [x] CA1 `escapeHtml` nunca deja `< > " '` (fast-check).
- [x] CA2 VIN parcial; nunca el completo en el HTML.
- [x] CA3 Solo secciones hechas, con descargos y texto escapado; fecha sin hora.
- [x] CA4 El resultado de una sección llega al exportador desde la UI.
- [ ] CA5 PDF generado y compartido en el teléfono — **verificación manual del usuario**.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 9 → **8.8/10 PASA**

## Notas de cierre (2026-11-28)

El trayecto (0051) no entra en el informe (no se pidió en el roadmap: "3-6"). Los resultados no persisten entre arranques de la app.
