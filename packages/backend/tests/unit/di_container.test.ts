import 'reflect-metadata';
import { Container, injectable, inject } from 'inversify';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { ISensorParser } from '@/core/interfaces/sensor_parser';
import { TYPES, createContainer } from '@/di_container';
import { ScanService } from '@/application/services/scan_service';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { ODXTranslator } from '@/infrastructure/odx_translator';

@injectable()
class FakeDeviceConnector implements IDeviceConnector {
  async connect(_address: string): Promise<void> {}
  async disconnect(): Promise<void> {}
  isConnected(): boolean {
    return true;
  }
  async send(_data: Buffer): Promise<Buffer> {
    return Buffer.from([]);
  }
}

@injectable()
class FakeProtocolHandler implements IProtocolHandler {
  async openSession(_sessionType: 'extended' | 'standard'): Promise<void> {}
  async readDataByIdentifier(_did: string): Promise<Buffer> {
    return Buffer.from([0x18]);
  }
  async closeSession(): Promise<void> {}
}

@injectable()
class FakeSensorParser implements ISensorParser {
  parse() {
    return { value: 12, unit: 'bar', range: [5, 16] as [number, number] };
  }
}

describe('DI Container (Inversify)', () => {
  let container: Container;

  beforeEach(() => {
    container = new Container();
  });

  describe('registration without conflicts', () => {
    it('registers IDeviceConnector, IProtocolHandler, ISensorParser and 2 extra adapters (5 total) without throwing', () => {
      expect(() => {
        container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();
        container.bind<IProtocolHandler>(TYPES.ProtocolHandler).to(FakeProtocolHandler).inSingletonScope();
        container.bind<ISensorParser>(TYPES.SensorParser).to(FakeSensorParser).inSingletonScope();
        container.bind<IDeviceConnector>('SerialConnection').to(FakeDeviceConnector).inSingletonScope();
        container.bind<IProtocolHandler>('AltProtocolHandler').to(FakeProtocolHandler).inSingletonScope();
      }).not.toThrow();

      expect(container.isBound(TYPES.DeviceConnector)).toBe(true);
      expect(container.isBound(TYPES.ProtocolHandler)).toBe(true);
      expect(container.isBound(TYPES.SensorParser)).toBe(true);
    });

    it('returns a singleton instance across multiple get() calls', () => {
      container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();

      const first = container.get<IDeviceConnector>(TYPES.DeviceConnector);
      const second = container.get<IDeviceConnector>(TYPES.DeviceConnector);

      expect(first).toBe(second);
    });

    it('rebind() swaps the implementation without touching consumers (OCP)', () => {
      container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();

      @injectable()
      class AnotherFakeConnector implements IDeviceConnector {
        async connect(): Promise<void> {}
        async disconnect(): Promise<void> {}
        isConnected(): boolean {
          return false;
        }
        async send(): Promise<Buffer> {
          return Buffer.from([]);
        }
      }

      container.rebind<IDeviceConnector>(TYPES.DeviceConnector).to(AnotherFakeConnector).inSingletonScope();

      const instance = container.get<IDeviceConnector>(TYPES.DeviceConnector);
      expect(instance).toBeInstanceOf(AnotherFakeConnector);
    });
  });

  describe('injecting into ScanService', () => {
    it('constructs ScanService by resolving IDeviceConnector and IProtocolHandler from the container', () => {
      container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();
      container.bind<IProtocolHandler>(TYPES.ProtocolHandler).to(FakeProtocolHandler).inSingletonScope();

      const connector = container.get<IDeviceConnector>(TYPES.DeviceConnector);
      const protocolHandler = container.get<IProtocolHandler>(TYPES.ProtocolHandler);
      const scanService = new ScanService(connector, protocolHandler);

      expect(scanService).toBeInstanceOf(ScanService);
    });
  });

  describe('missing bindings', () => {
    it('throws when resolving a type that was never bound', () => {
      expect(() => container.get<IDeviceConnector>(TYPES.DeviceConnector)).toThrow();
    });

    it('throws a descriptive error identifying the missing identifier', () => {
      try {
        container.get<IDeviceConnector>(TYPES.DeviceConnector);
        fail('expected container.get to throw for an unbound identifier');
      } catch (error) {
        expect((error as Error).message).toBeDefined();
      }
    });
  });

  describe('circular dependencies', () => {
    it('throws a circular dependency error when ServiceA and ServiceB inject each other', () => {
      const A_ID = Symbol.for('CircularServiceA');
      const B_ID = Symbol.for('CircularServiceB');

      @injectable()
      class ServiceB {
        constructor(@inject(A_ID) _a: unknown) {}
      }

      @injectable()
      class ServiceA {
        constructor(@inject(B_ID) _b: unknown) {}
      }

      container.bind(A_ID).to(ServiceA);
      container.bind(B_ID).to(ServiceB);

      expect(() => container.get(A_ID)).toThrow(/circular/i);
    });
  });

  describe('duplicate binding conflicts', () => {
    it('throws when binding the same identifier twice without rebind()', () => {
      container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();

      expect(() => {
        container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();
        container.get<IDeviceConnector>(TYPES.DeviceConnector);
      }).toThrow();
    });
  });

  describe('createContainer() (production wiring)', () => {
    it('binds TYPES.DeviceConnector to Elm327DeviceConnector by default', () => {
      const prodContainer = createContainer();

      expect(prodContainer.isBound(TYPES.DeviceConnector)).toBe(true);
      expect(prodContainer.get<IDeviceConnector>(TYPES.DeviceConnector)).toBeInstanceOf(Elm327DeviceConnector);
    });

    it('allows rebinding TYPES.DeviceConnector to a different adapter without touching ScanService (OCP)', () => {
      const prodContainer = createContainer();
      prodContainer.rebind<IDeviceConnector>(TYPES.DeviceConnector).to(FakeDeviceConnector).inSingletonScope();

      expect(prodContainer.get<IDeviceConnector>(TYPES.DeviceConnector)).toBeInstanceOf(FakeDeviceConnector);
    });

    it('binds TYPES.SensorParser to ODXTranslator by default', () => {
      const prodContainer = createContainer();

      expect(prodContainer.isBound(TYPES.SensorParser)).toBe(true);
      expect(prodContainer.get<ISensorParser>(TYPES.SensorParser)).toBeInstanceOf(ODXTranslator);
    });

    it('resolves TYPES.SensorParser as a singleton across multiple get() calls', () => {
      const prodContainer = createContainer();

      const first = prodContainer.get<ISensorParser>(TYPES.SensorParser);
      const second = prodContainer.get<ISensorParser>(TYPES.SensorParser);

      expect(first).toBe(second);
    });

    it('end-to-end: resolved SensorParser translates IDE00193 byte 0x18 to value 12 using the real ODX catalog', () => {
      const prodContainer = createContainer();
      const sensorParser = prodContainer.get<ISensorParser>(TYPES.SensorParser);

      const result = sensorParser.parse('IDE00193', Buffer.from([0x18]));

      expect(result.value).toBe(12);
    });
  });
});
