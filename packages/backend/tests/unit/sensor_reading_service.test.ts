import { SensorReadingService } from '@/application/services/sensor_reading_service';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { ISensorParser } from '@/core/interfaces/sensor_parser';
import { SensorValue } from '@/core/value_objects/sensor_reading';
import { InvalidDiagnosticIdentifierError } from '@/core/exceptions/parse_error';

function buildMockProtocol(): jest.Mocked<IProtocolHandler> {
  return {
    openSession: jest.fn().mockResolvedValue(undefined),
    readDataByIdentifier: jest.fn().mockResolvedValue(Buffer.from([0x18])),
    closeSession: jest.fn().mockResolvedValue(undefined)
  };
}

function buildMockParser(): jest.Mocked<ISensorParser> {
  return {
    parse: jest.fn().mockReturnValue(SensorValue.create({ value: 12, unit: 'bar', range: [5, 16] }))
  };
}

describe('SensorReadingService (design D13)', () => {
  it('CA6: readSensor("IDE00193") orchestrates open -> read -> parse -> close and returns the DTO', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    const service = new SensorReadingService(protocol, parser);

    const result = await service.readSensor('IDE00193');

    expect(protocol.openSession).toHaveBeenCalledWith('extended'); // BR1
    expect(protocol.readDataByIdentifier).toHaveBeenCalledWith('IDE00193');
    expect(parser.parse).toHaveBeenCalledWith('IDE00193', Buffer.from([0x18]));
    expect(protocol.closeSession).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      did: 'IDE00193',
      value: 12,
      unit: 'bar',
      withinRange: true,
      range: [5, 16]
    });
  });

  it('calls protocol methods in order: openSession before readDataByIdentifier before closeSession', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    const service = new SensorReadingService(protocol, parser);
    const callOrder: string[] = [];
    protocol.openSession.mockImplementation(async () => { callOrder.push('open'); });
    protocol.readDataByIdentifier.mockImplementation(async () => { callOrder.push('read'); return Buffer.from([0x18]); });
    protocol.closeSession.mockImplementation(async () => { callOrder.push('close'); });

    await service.readSensor('IDE00193');

    expect(callOrder).toEqual(['open', 'read', 'close']);
  });

  it('fail-fast: throws InvalidDiagnosticIdentifierError for a malformed DID before touching the protocol handler', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    const service = new SensorReadingService(protocol, parser);

    await expect(service.readSensor('BADID')).rejects.toBeInstanceOf(InvalidDiagnosticIdentifierError);
    expect(protocol.openSession).not.toHaveBeenCalled();
    expect(protocol.closeSession).not.toHaveBeenCalled();
  });

  it('BR3: closeSession() is called even when readDataByIdentifier rejects', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    protocol.readDataByIdentifier.mockRejectedValue(new Error('upstream failure'));
    const service = new SensorReadingService(protocol, parser);

    await expect(service.readSensor('IDE00193')).rejects.toThrow('upstream failure');
    expect(protocol.closeSession).toHaveBeenCalledTimes(1);
  });

  it('BR3: closeSession() is called even when openSession rejects', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    protocol.openSession.mockRejectedValue(new Error('open failed'));
    const service = new SensorReadingService(protocol, parser);

    await expect(service.readSensor('IDE00193')).rejects.toThrow('open failed');
    expect(protocol.closeSession).toHaveBeenCalledTimes(1);
  });

  it('propagates the original error even when readDataByIdentifier rejects (closeSession succeeds)', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    protocol.readDataByIdentifier.mockRejectedValue(new Error('specific read failure'));
    const service = new SensorReadingService(protocol, parser);

    await expect(service.readSensor('IDE00193')).rejects.toThrow('specific read failure');
  });

  it('does not call the parser when readDataByIdentifier rejects', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    protocol.readDataByIdentifier.mockRejectedValue(new Error('upstream failure'));
    const service = new SensorReadingService(protocol, parser);

    await expect(service.readSensor('IDE00193')).rejects.toThrow();
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it('withinRange reflects false when the parsed sensor value is out of range', async () => {
    const protocol = buildMockProtocol();
    const parser = buildMockParser();
    parser.parse.mockReturnValue(SensorValue.create({ value: 1, unit: 'bar', range: [5, 16] }));
    const service = new SensorReadingService(protocol, parser);

    const result = await service.readSensor('IDE00193');

    expect(result.withinRange).toBe(false);
    expect(result.value).toBe(1);
  });
});
