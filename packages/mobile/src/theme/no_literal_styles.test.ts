import * as fs from 'fs';
import * as path from 'path';

/** Todos los .tsx de producción de src (sin tests). */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return e.name.endsWith('.tsx') && !e.name.includes('.test.') ? [p] : [];
  });
}

describe('estilos sin literales (auditoría UI 2026-12, #2)', () => {
  it('ningún fontSize numérico fuera de theme/tokens.ts: todo sale de typography', () => {
    const src = path.resolve(__dirname, '..');
    const offenders = sourceFiles(src).flatMap((f) =>
      fs.readFileSync(f, 'utf8').split(/\r?\n/)
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => /fontSize:\s*\d/.test(line))
        .map(({ i }) => `${path.relative(src, f)}:${i + 1}`)
    );
    expect(offenders).toEqual([]);
  });
});
