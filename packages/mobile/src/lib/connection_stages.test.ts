import { CONNECTION_STAGES, STAGE_LABEL, connectionStepsView, type ConnectionProgress } from './connection_stages';

describe('connection_stages (UI step 5a)', () => {
  it('eight stages in the real order of the flow, each with text', () => {
    expect(CONNECTION_STAGES).toEqual([
      'searching', 'adapter_found', 'connecting', 'adapter_connected', 'ecu_detected', 'protocol', 'discovering', 'ready'
    ]);
    expect(CONNECTION_STAGES.map((s) => STAGE_LABEL[s])).toEqual([
      'Buscando adaptador', 'Adaptador encontrado', 'Conectando', 'Adaptador conectado',
      'ECU detectada', 'Identificando protocolo', 'Descubriendo datos', 'Lectura disponible'
    ]);
  });

  it('in progress: previous done, current active, the rest pending', () => {
    const v = connectionStepsView({ stage: 'adapter_connected', failure: null });
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'active', 'pending', 'pending', 'pending', 'pending']);
    expect(v.failure).toBeNull();
    expect(v.finished).toBe(false);
  });

  it('reading available: everything done and finished', () => {
    const v = connectionStepsView({ stage: 'ready', failure: null });
    expect(v.steps.every((s) => s.state === 'done')).toBe(true);
    expect(v.finished).toBe(true);
  });

  it('failure: marks the stage that failed, gives the last correct step and the cause in plain language', () => {
    const p: ConnectionProgress = { stage: 'ecu_detected', failure: new Error('NO DATA') };
    const v = connectionStepsView(p);
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'failed', 'pending', 'pending', 'pending']);
    expect(v.failure).toEqual({
      lastOk: 'Adaptador conectado',
      failedAt: 'ECU detectada',
      cause: 'La centralita no devolvió datos. Da el contacto (o arranca el motor) y reintenta.'
    });
  });

  it('failure in the first stage: there is no previous correct step', () => {
    const v = connectionStepsView({ stage: 'searching', failure: new Error('Bluetooth powered off') });
    expect(v.failure?.lastOk).toBeNull();
    expect(v.failure?.cause).toMatch(/Bluetooth está apagado/);
  });

  it('each step has a distinct text icon per state (not only color)', () => {
    const v = connectionStepsView({ stage: 'protocol', failure: new Error('x') });
    const icons = new Set(v.steps.map((s) => s.icon));
    expect(icons.size).toBe(3); // done, failed, pending
  });
});
