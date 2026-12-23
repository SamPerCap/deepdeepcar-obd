# Third-party data

The code of this repository is [MIT](LICENSE). Some bundled data comes from other projects and keeps its own licence.

| Data | Files | Origin | Licence | Changes |
|---|---|---|---|---|
| Seat Ibiza codes and formulas | `packages/mobile/src/infrastructure/obdb_did_catalog.json` | [OBDb](https://github.com/OBDb) contributors | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | selected, translated, ranges and explanations added |
| Volkswagen group candidate formulas | `packages/mobile/src/infrastructure/vag_candidate_catalog.json` | OBDb contributors, as converted by [Caruspex](https://github.com/SenseiIssei/Caruspex) | CC BY-SA 4.0 | selected, reduced to linear formulas, translated, validation state added |
| Code dictionary | `docs/ecu_codes.json`, `docs/ecu_codes.csv` | partly OBDb contributors | CC BY-SA 4.0 for that part | merged with our own data |
| Fault-code texts | `packages/mobile/src/infrastructure/dtc_catalog_generic.json`, `dtc_catalog_vag.json` | Caruspex, Copyright (c) 2026 SenseiIssei; facts from obdex (CC0-1.0), GM and NHTSA documents | MIT (full notice in the `license` field of each file) | Spanish texts only, terms corrected |
| Failure type list | `packages/mobile/src/lib/failure_type.ts` | Caruspex, Copyright (c) 2026 SenseiIssei | MIT (same notice) | texts written in Spanish |

Each data file also carries its attribution, so it travels with the app.
