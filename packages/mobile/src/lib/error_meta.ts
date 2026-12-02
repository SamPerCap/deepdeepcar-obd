/** Name + message of an unknown error, for meta. */
/* SPEC 0054 */
export function errorMeta(error: unknown): { error: string; errorMessage: string } {
  if (error instanceof Error) return { error: error.name, errorMessage: error.message };
  return { error: typeof error, errorMessage: String(error) };
}

