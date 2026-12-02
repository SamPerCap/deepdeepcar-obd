import { inject, injectable, unmanaged } from 'inversify';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import {
  ELM327_CR,
  encodeUdsToElm327,
  decodeElm327ToUds,
  findElm327ErrorToken
} from '@/infrastructure/ble/elm327_codec';
import { TYPES } from '@/di_types';

export interface Elm327ConnectorOptions {
  header: string; // ATSH header, uppercase hex, no 'AT', e.g. '7E0'
  initSequence: readonly string[]; // AT cmds WITHOUT trailing CR; connector appends CR
}

export const DEFAULT_ELM327_OPTIONS: Elm327ConnectorOptions = {
  header: '7E0',
  initSequence: ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0']
};

/**
 * IDeviceConnector over a BleBytePipe for ELM327-class adapters (SPEC 0011).
 * Orchestrates lifecycle (open/init AT sequence/header/close), UDS<->ASCII-hex
 * via the pure codec, and connection state. Encoding boundary ('ascii') is
 * owned here. AT commands are data-driven from options (OCP): no AT literal is
 * hardcoded in send().
 */
@injectable()
export class Elm327DeviceConnector implements IDeviceConnector {
  private connected = false;

  constructor(
    @inject(TYPES.BleBytePipe) private readonly pipe: BleBytePipe,
    @unmanaged() private readonly options: Elm327ConnectorOptions = DEFAULT_ELM327_OPTIONS
  ) {}

  isConnected(): boolean {
    return this.connected;
  }

  async connect(address: string): Promise<void> {
    await this.pipe.open(address);
    for (const cmd of this.options.initSequence) {
      await this.runAtCommand(cmd);
    }
    await this.runAtCommand('ATSH' + this.options.header);
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    await this.pipe.close();
    this.connected = false;
  }

  async send(data: Buffer): Promise<Buffer> {
    if (!this.connected) {
      throw new ConnectionError('Elm327DeviceConnector.send() called before connect().');
    }
    const requestLine = encodeUdsToElm327(data);
    const raw = await this.pipe.writeAndRead(Buffer.from(requestLine, 'ascii'));
    return decodeElm327ToUds(raw.toString('ascii'));
  }

  private async runAtCommand(cmd: string): Promise<void> {
    const line = cmd + ELM327_CR;
    const raw = await this.pipe.writeAndRead(Buffer.from(line, 'ascii'));
    const text = raw.toString('ascii').toUpperCase();
    const token = findElm327ErrorToken(text);
    if (token !== null) {
      throw new Elm327Error(`ELM327: init command "${cmd}" failed (${token}).`);
    }
  }
}
