const mockRepo = {
  getDemoMode: jest.fn(),
  getRecordingEnabled: jest.fn(),
  purgeOldRecordings: jest.fn(),
  createRecordingSession: jest.fn()
};
jest.mock('@/services/session_recording_repository', () => ({
  MAX_RECORDING_SESSIONS: 20,
  SqliteTraceSink: jest.fn().mockImplementation(() => ({ append: jest.fn(), flush: jest.fn() })),
  getDemoMode: () => mockRepo.getDemoMode(),
  getRecordingEnabled: () => mockRepo.getRecordingEnabled(),
  purgeOldRecordings: (k: number) => mockRepo.purgeOldRecordings(k),
  createRecordingSession: (h: unknown) => mockRepo.createRecordingSession(h)
}));
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { RecordingBleBytePipe } from '@/infrastructure/recording/recording_byte_pipe';
import { ReplayBleBytePipe } from '@/infrastructure/recording/replay_byte_pipe';
import { SimulatedEcuPipe } from '@/infrastructure/simulation/simulated_ecu_pipe';
import { scenarioFromAddress, selectPipeFactory, simAddress } from './session_pipe_selector';

const real = {} as BleBytePipe;
const createReal = jest.fn(() => real);

beforeEach(() => {
  jest.clearAllMocks();
  mockRepo.getDemoMode.mockResolvedValue(false);
  mockRepo.getRecordingEnabled.mockResolvedValue(false);
  mockRepo.purgeOldRecordings.mockResolvedValue(0);
  mockRepo.createRecordingSession.mockResolvedValue(42);
});

describe('selectPipeFactory (SPEC 0044)', () => {
  it('uses the real pipe when neither demo nor recording is on, without purging', async () => {
    expect((await selectPipeFactory('AA'))(createReal)).toBe(real);
    expect(mockRepo.purgeOldRecordings).not.toHaveBeenCalled();
  });

  it('CA7 call-site: recording purges to 19 (room for the new one) before creating the session, and wraps the real pipe', async () => {
    mockRepo.getRecordingEnabled.mockResolvedValue(true);
    const order: string[] = [];
    mockRepo.purgeOldRecordings.mockImplementation(async () => void order.push('purge'));
    mockRepo.createRecordingSession.mockImplementation(async () => (order.push('create'), 42));
    const pipe = (await selectPipeFactory('AA:BB'))(createReal);
    expect(order).toEqual(['purge', 'create']);
    expect(mockRepo.purgeOldRecordings).toHaveBeenCalledWith(19);
    expect(mockRepo.createRecordingSession).toHaveBeenCalledWith(expect.objectContaining({ format: 'ddc-trace', adapter: { address: 'AA:BB' } }));
    expect(pipe).toBeInstanceOf(RecordingBleBytePipe);
    expect(createReal).toHaveBeenCalledTimes(1);
  });

  it('the DEMO address replays the bundled trace and never builds the real BLE pipe', async () => {
    expect((await selectPipeFactory('DEMO'))(createReal)).toBeInstanceOf(ReplayBleBytePipe);
    expect(createReal).not.toHaveBeenCalled();
  });

  it('a real address never gets the replay pipe, even with the demo flag on', async () => {
    mockRepo.getDemoMode.mockResolvedValue(true);
    expect((await selectPipeFactory('AA:BB'))(createReal)).toBe(real);
  });

  it('falls back to the real pipe if settings/purge fail (recording never blocks connecting)', async () => {
    mockRepo.getRecordingEnabled.mockResolvedValue(true);
    mockRepo.purgeOldRecordings.mockRejectedValue(new Error('db locked'));
    expect((await selectPipeFactory('AA'))(createReal)).toBe(real);
  });

  it('SIM:<scenario> uses the simulator without creating the real pipe', async () => {
    const pipe = (await selectPipeFactory(simAddress('mil_on')))(createReal);
    expect(pipe).toBeInstanceOf(SimulatedEcuPipe);
    expect(createReal).not.toHaveBeenCalled();
  });

  it('SIM with recording active: records the simulator', async () => {
    mockRepo.getRecordingEnabled.mockResolvedValue(true);
    const pipe = (await selectPipeFactory(simAddress('healthy')))(createReal);
    expect(pipe).toBeInstanceOf(RecordingBleBytePipe);
    expect(createReal).not.toHaveBeenCalled();
  });

  it('scenarioFromAddress rejects unknown scenarios and real addresses', () => {
    expect(scenarioFromAddress('SIM:healthy')).toBe('healthy');
    expect(scenarioFromAddress('SIM:nope')).toBeNull();
    expect(scenarioFromAddress('AA:BB:CC:DD:EE:FF')).toBeNull();
  });
});
