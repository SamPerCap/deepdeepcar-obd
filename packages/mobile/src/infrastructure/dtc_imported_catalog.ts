/**
 * SPEC 0086 - imported fault texts (from Caruspex, MIT: the notice is in each file's `license`
 * field), written by `scripts/gen_dtc_catalog.py`. A table is one list of shared phrases and one
 * text record per code, `CODE|severity|single|part|args|fault|lead`, so loading it builds no
 * objects. Each file is required on the first lookup, never at app start.
 */

export interface ImportedDtcTable {
  readonly version: number;
  readonly license: string;
  readonly source: string;
  readonly phrases: readonly string[];
  readonly records: string;
}

export interface ImportedDtc {
  readonly description: string;
  readonly severity: 'low' | 'medium' | 'high';
  readonly singleSource: boolean;
}

export type ImportedTableName = 'generic' | 'vag';

const LOADERS: Readonly<Record<ImportedTableName, () => ImportedDtcTable>> = {
  generic: () => require('./dtc_catalog_generic.json') as ImportedDtcTable,
  vag: () => require('./dtc_catalog_vag.json') as ImportedDtcTable
};

const loaded: Partial<Record<ImportedTableName, ImportedDtcTable>> = {};

export function importedTable(name: ImportedTableName): ImportedDtcTable {
  return (loaded[name] ??= LOADERS[name]());
}

const SEVERITY = { h: 'high', m: 'medium', l: 'low' } as const;

/** «Abc» → «abc» to continue a sentence; acronyms (ABS, CAN) are left alone. */
function continued(text: string): string {
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ ]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

const capitalized = (text: string): string => text[0].toUpperCase() + text.slice(1);

function compose(table: ImportedDtcTable, fields: readonly string[]): string {
  const [, , , part, args, fault, lead] = fields;
  const values = args ? args.split(',') : [];
  const what = table.phrases[Number(part)].replace(/%(\d)/g, (all, n) => values[Number(n) - 1] ?? all);
  if (fault === '') return `${capitalized(what)}.`;
  const how = table.phrases[Number(fault)];
  const [first, second] = lead ? [how, what] : [what, how];
  const joint = first.includes(':') ? ', ' : ': ';
  return `${capitalized(first)}${joint}${continued(second)}.`;
}

/** The imported text of `code` in that table, or null if the table does not have it. */
export function findImportedDtc(name: ImportedTableName, code: string): ImportedDtc | null {
  const table = importedTable(name);
  const start = table.records.indexOf(`\n${code}|`);
  if (start < 0) return null;
  const fields = table.records.slice(start + 1, table.records.indexOf('\n', start + 1)).split('|');
  return {
    description: compose(table, fields),
    severity: SEVERITY[fields[1] as keyof typeof SEVERITY],
    singleSource: fields[2] === '1'
  };
}

export function importedDtcCodes(name: ImportedTableName): string[] {
  return importedTable(name)
    .records.split('\n')
    .filter(Boolean)
    .map((line) => line.slice(0, line.indexOf('|')));
}
