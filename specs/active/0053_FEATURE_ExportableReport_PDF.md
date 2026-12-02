# SPEC 0053 — Exportable PDF report (pre-ITV, used car, DTC, health, evolution)

Status: active (partial: AC5 pending manual verification) · Estimated effort: S-M · Depends on: 0046-0049, 0052 · Libraries: `expo-print` ~12.4, `expo-sharing` ~11.5 (SDK 49)

## Objective

A PDF the user can show to the seller or the workshop, or keep before the ITV, with what was checked in the session and the same disclaimers as the app.

## Requirements

- **RF1** `store/health_report_store.ts` (zustand, in memory): each `HealthScreen` section stores its latest result when it finishes (even if the screen has been closed).
- **RF2** `lib/report_html.ts:buildReportHtml` (pure): only the sections performed; traffic lights; all variable text escaped (`escapeHtml`); disclaimer per section and general; date without time; partial VIN (`maskVin`: first 3 + last 4).
- **RF3** `services/report_export.ts:exportHealthReport`: `Print.printToFileAsync({html})` + `Sharing.shareAsync` (PDF). Without content → explanatory error.
- **RF4** «Informe PDF» (PDF report) section in `HealthScreen`.

## Acceptance criteria

- [x] AC1 `escapeHtml` never leaves `< > " '` (fast-check).
- [x] AC2 Partial VIN; never the full one in the HTML.
- [x] AC3 Only sections done, with disclaimers and escaped text; date without time.
- [x] AC4 A section's result reaches the exporter from the UI.
- [ ] AC5 PDF generated and shared on the phone — **manual user verification**.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 9 → **8.8/10 PASS**

## Closing notes (2026-11-28)

The trip (0051) does not go in the report (not requested in the roadmap: "3-6"). Results do not persist between app launches.
