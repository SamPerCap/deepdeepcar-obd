import { humanizeError } from '@/lib/humanize_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { NoActiveSessionError } from '@/services/sensor_reader';

describe('humanizeError', () => {
  it('timeout → da el contacto y reintenta', () => {
    expect(humanizeError(new TimeoutError(5000, 'read'))).toMatch(/contacto.*reintenta/i);
    expect(humanizeError(new Error('Request timed out'))).toMatch(/contacto/i);
  });
  it('NO DATA → la centralita no devolvió datos', () => {
    expect(humanizeError(new Error('ELM327: NO DATA'))).toMatch(/no devolvió datos/i);
  });
  it('sin sesión → conecta el adaptador', () => {
    expect(humanizeError(new NoActiveSessionError())).toMatch(/adaptador conectado/i);
  });
  it('desconexión → reconecta', () => {
    expect(humanizeError(new ConnectionError('Device was disconnected'))).toMatch(/conexión con el adaptador/i);
    expect(humanizeError(new Error('Device ab disconnected'))).toMatch(/conexión con el adaptador/i);
  });
  it('permisos y Bluetooth apagado', () => {
    expect(humanizeError(new Error('BluetoothLE is unauthorized'))).toMatch(/permiso/i);
    expect(humanizeError(new Error('Permission denied'))).toMatch(/permiso/i);
    expect(humanizeError(new Error('BluetoothLE is powered off'))).toMatch(/Bluetooth está apagado/i);
  });
  it('no se comunica con el coche', () => {
    expect(humanizeError(new Error('UNABLE TO CONNECT'))).toMatch(/no logra hablar con el coche/i);
  });
  it('desconocido → genérico en español, sin el texto crudo', () => {
    const msg = humanizeError('Probe failed: xyz');
    expect(msg).not.toContain('Probe failed');
    expect(msg).toMatch(/reintenta/i);
  });
});
