import { humanizeError } from '@/lib/humanize_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { NoActiveSessionError } from '@/services/sensor_reader';

describe('humanizeError', () => {
  it('timeout → turn the ignition on and retry', () => {
    expect(humanizeError(new TimeoutError(5000, 'read'))).toMatch(/contacto.*reintenta/i);
    expect(humanizeError(new Error('Request timed out'))).toMatch(/contacto/i);
  });
  it('NO DATA → the ECU returned no data', () => {
    expect(humanizeError(new Error('ELM327: NO DATA'))).toMatch(/no devolvió datos/i);
  });
  it('no session → connect the adapter', () => {
    expect(humanizeError(new NoActiveSessionError())).toMatch(/adaptador conectado/i);
  });
  it('disconnection → reconnect', () => {
    expect(humanizeError(new ConnectionError('Device was disconnected'))).toMatch(/conexión con el adaptador/i);
    expect(humanizeError(new Error('Device ab disconnected'))).toMatch(/conexión con el adaptador/i);
  });
  it('permissions and Bluetooth off', () => {
    expect(humanizeError(new Error('BluetoothLE is unauthorized'))).toMatch(/permiso/i);
    expect(humanizeError(new Error('Permission denied'))).toMatch(/permiso/i);
    expect(humanizeError(new Error('BluetoothLE is powered off'))).toMatch(/Bluetooth está apagado/i);
  });
  it('does not communicate with the car', () => {
    expect(humanizeError(new Error('UNABLE TO CONNECT'))).toMatch(/no logra hablar con el coche/i);
  });
  it('unknown → generic Spanish message, without the raw text', () => {
    const msg = humanizeError('Probe failed: xyz');
    expect(msg).not.toContain('Probe failed');
    expect(msg).toMatch(/reintenta/i);
  });
});
