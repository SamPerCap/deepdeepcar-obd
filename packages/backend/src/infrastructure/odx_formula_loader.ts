import fs from 'fs';
import path from 'path';
import { ZodError } from 'zod';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';
import { ODXFormula, odxFormulaFileSchema } from '@/infrastructure/odx_formula_schema';

/**
 * Default catalog location, resolved relative to the compiled/loaded
 * module (works both from src/ under ts-node and dist/ after build,
 * as long as odx_formulas.json is copied alongside the JS output).
 */
export const DEFAULT_ODX_FORMULAS_PATH = path.join(__dirname, 'odx_formulas.json');

/**
 * Reads the ODX formula catalog from disk at call time (not a static
 * `import`) so the JSON file can be edited/redeployed without a
 * recompile (RF8). Any failure — missing file, invalid JSON, schema
 * mismatch — becomes a single, fail-fast InvalidFormulaConfigError.
 */
export function loadOdxFormulas(filePath: string = DEFAULT_ODX_FORMULAS_PATH): ReadonlyMap<string, ODXFormula> {
  const raw = readJsonFile(filePath);
  return toFormulaMap(raw);
}

function readJsonFile(filePath: string): unknown {
  let contents: string;
  try {
    contents = fs.readFileSync(filePath, 'utf-8');
  } catch (error) {
    throw new InvalidFormulaConfigError(`Could not read ODX formula file at "${filePath}": ${String(error)}`);
  }

  try {
    return JSON.parse(contents);
  } catch (error) {
    throw new InvalidFormulaConfigError(`ODX formula file at "${filePath}" is not valid JSON: ${String(error)}`);
  }
}

function toFormulaMap(raw: unknown): ReadonlyMap<string, ODXFormula> {
  const result = odxFormulaFileSchema.safeParse(raw);
  if (!result.success) {
    throw new InvalidFormulaConfigError(summarizeZodError(result.error));
  }
  return new Map(Object.entries(result.data));
}

function summarizeZodError(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}
