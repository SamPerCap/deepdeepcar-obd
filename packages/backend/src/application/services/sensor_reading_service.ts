import { inject, injectable } from 'inversify';
import { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { ISensorParser, SensorValueLike } from '@/core/interfaces/sensor_parser';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';
import { TYPES } from '@/di_types';

/**
 * Orchestrates a single sensor read: opens an extended UDS session (BR1),
 * reads raw bytes by DID, parses them via the ODX translator, and always
 * closes the session in `finally` (BR3). SRP: no protocol/parsing logic here.
 */
@injectable()
export class SensorReadingService {
  constructor(
    @inject(TYPES.ProtocolHandler) private readonly protocol: IProtocolHandler,
    @inject(TYPES.SensorParser) private readonly parser: ISensorParser
  ) {}

  async readSensor(did: string): Promise<SensorReadingResponseDTO> {
    const identifier = DiagnosticIdentifier.create(did); // fail-fast format (400)
    try {
      await this.protocol.openSession('extended'); // BR1
      const raw = await this.protocol.readDataByIdentifier(identifier.value);
      const sensorValue = this.parser.parse(identifier.value, raw);
      return SensorReadingService.toDTO(identifier.value, sensorValue);
    } finally {
      await this.protocol.closeSession(); // BR3: always clean up
    }
  }

  private static toDTO(did: string, sensor: SensorValueLike): SensorReadingResponseDTO {
    const [min, max] = sensor.range;
    return {
      did,
      value: sensor.value,
      unit: sensor.unit,
      withinRange: sensor.value >= min && sensor.value <= max,
      range: [min, max]
    };
  }
}
