/**
 * Audit 2026-11-29, block C (U4): a single translator from errors to text with an action.
 * The technical detail goes to the log (`errorMeta`), never to the screen.
 */
const RULES: ReadonlyArray<{ test: (name: string, msg: string) => boolean; text: string }> = [
  { test: (n) => n === 'NoActiveSessionError', text: 'No hay adaptador conectado. Conéctalo y reintenta.' },
  { test: (_n, m) => /unauthori[sz]ed|permission|permiso|denied/i.test(m), text: 'Falta el permiso de Bluetooth. Concédelo en los ajustes del teléfono y reintenta.' },
  { test: (_n, m) => /powered ?off|bluetooth.*(off|apagado)/i.test(m), text: 'El Bluetooth está apagado. Actívalo y reintenta.' },
  { test: (n, m) => n === 'ConnectionError' || /disconnect|link lost|desconect/i.test(m), text: 'Se perdió la conexión con el adaptador. Acércate al coche y vuelve a conectar.' },
  { test: (n, m) => n === 'TimeoutError' || /time(d)? ?out/i.test(m), text: 'El coche no respondió a tiempo. Da el contacto y reintenta.' },
  { test: (_n, m) => /NO DATA/i.test(m), text: 'La centralita no devolvió datos. Da el contacto (o arranca el motor) y reintenta.' },
  { test: (_n, m) => /UNABLE TO CONNECT|BUS ERROR|BUS INIT|CAN ERROR|STOPPED/i.test(m), text: 'El adaptador no logra hablar con el coche. Comprueba que está bien enchufado y el contacto dado.' },
];

const FALLBACK = 'Algo ha fallado. Reintenta; si se repite, exporta el diagnóstico desde Ajustes.';

export function humanizeError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  const msg = error instanceof Error ? error.message : String(error);
  return RULES.find((r) => r.test(name, msg))?.text ?? FALLBACK;
}
