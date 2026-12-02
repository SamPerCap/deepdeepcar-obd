import { healthCheckStep, isEngineRunning, IGNITION_SAMPLES, HEALTH_ABORT_DISCONNECTED } from './health_check_flow';

describe('health_check_flow (U5: chequeo guiado)', () => {
  it('paso 1: contacto, cuenta atrás hasta arrancar', () => {
    const s = healthCheckStep(0, 60, false, 1000);
    expect(s.phase).toBe('ignition');
    expect(s.title).toMatch(/Paso 1 de 3/);
    expect(s.secondsLeft).toBe(IGNITION_SAMPLES);
    expect(healthCheckStep(4, 60, false, 1000).secondsLeft).toBe(IGNITION_SAMPLES - 4);
  });
  it('paso 2: ARRANCA AHORA cuando acaba la fase de contacto y no hay rpm', () => {
    const s = healthCheckStep(IGNITION_SAMPLES, 60, false, 1000);
    expect(s.phase).toBe('crank');
    expect(s.title).toMatch(/ARRANCA AHORA/);
    expect(s.secondsLeft).toBe(60 - IGNITION_SAMPLES);
  });
  it('paso 3: ralentí en cuanto se ve el motor en marcha, con segundos restantes', () => {
    const s = healthCheckStep(20, 60, true, 1000);
    expect(s.phase).toBe('idle');
    expect(s.title).toMatch(/Paso 3 de 3/);
    expect(s.secondsLeft).toBe(40);
  });
  it('motor ya en marcha desde el principio salta al ralentí', () => {
    expect(healthCheckStep(1, 60, true, 1000).phase).toBe('idle');
  });
  it('fin', () => {
    const s = healthCheckStep(60, 60, true, 1000);
    expect(s.phase).toBe('done');
    expect(s.secondsLeft).toBe(0);
  });
  it('progreso 0..1', () => {
    expect(healthCheckStep(30, 60, true, 1000).progress).toBeCloseTo(0.5);
    expect(healthCheckStep(90, 60, true, 1000).progress).toBe(1);
  });
  it('motor en marcha: rpm > 300', () => {
    expect(isEngineRunning(null)).toBe(false);
    expect(isEngineRunning(0)).toBe(false);
    expect(isEngineRunning(250)).toBe(false);
    expect(isEngineRunning(780)).toBe(true);
  });
  it('mensaje de aborto por desconexión', () => {
    expect(HEALTH_ABORT_DISCONNECTED).toMatch(/conexión/);
  });
});
