import { CONNECTION_STAGES, STAGE_LABEL, connectionStepsView, type ConnectionProgress } from './connection_stages';

describe('connection_stages (UI paso 5a)', () => {
  it('ocho etapas en el orden real del flujo, cada una con texto', () => {
    expect(CONNECTION_STAGES).toEqual([
      'searching', 'adapter_found', 'connecting', 'adapter_connected', 'ecu_detected', 'protocol', 'discovering', 'ready'
    ]);
    expect(CONNECTION_STAGES.map((s) => STAGE_LABEL[s])).toEqual([
      'Buscando adaptador', 'Adaptador encontrado', 'Conectando', 'Adaptador conectado',
      'ECU detectada', 'Identificando protocolo', 'Descubriendo datos', 'Lectura disponible'
    ]);
  });

  it('en curso: anteriores hechas, la actual activa, el resto pendientes', () => {
    const v = connectionStepsView({ stage: 'adapter_connected', failure: null });
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'active', 'pending', 'pending', 'pending', 'pending']);
    expect(v.failure).toBeNull();
    expect(v.finished).toBe(false);
  });

  it('lectura disponible: todo hecho y terminado', () => {
    const v = connectionStepsView({ stage: 'ready', failure: null });
    expect(v.steps.every((s) => s.state === 'done')).toBe(true);
    expect(v.finished).toBe(true);
  });

  it('fallo: marca la etapa que falló, da el último paso correcto y la causa en lenguaje claro', () => {
    const p: ConnectionProgress = { stage: 'ecu_detected', failure: new Error('NO DATA') };
    const v = connectionStepsView(p);
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'failed', 'pending', 'pending', 'pending']);
    expect(v.failure).toEqual({
      lastOk: 'Adaptador conectado',
      failedAt: 'ECU detectada',
      cause: 'La centralita no devolvió datos. Da el contacto (o arranca el motor) y reintenta.'
    });
  });

  it('fallo en la primera etapa: no hay paso correcto previo', () => {
    const v = connectionStepsView({ stage: 'searching', failure: new Error('Bluetooth powered off') });
    expect(v.failure?.lastOk).toBeNull();
    expect(v.failure?.cause).toMatch(/Bluetooth está apagado/);
  });

  it('cada paso lleva icono de texto distinto por estado (no solo color)', () => {
    const v = connectionStepsView({ stage: 'protocol', failure: new Error('x') });
    const icons = new Set(v.steps.map((s) => s.icon));
    expect(icons.size).toBe(3); // hecho, fallido, pendiente
  });
});
