import { drivingRefs } from './driving_refs';

describe('drivingRefs (SPEC 0073)', () => {
  it('uses the pins the car has, in pin order', () => {
    expect(drivingRefs(['PID:05', 'DID:9999', 'PID:0C'], ['PID:0C', 'PID:05', 'PID:0D'], 3)).toEqual(['PID:05', 'PID:0C']);
  });
  it('falls back to the first identified sensors without usable pins', () => {
    expect(drivingRefs(['DID:9999'], ['PID:0C', 'PID:05', 'PID:0D', 'PID:42'], 3)).toEqual(['PID:0C', 'PID:05', 'PID:0D']);
    expect(drivingRefs([], [], 3)).toEqual([]);
  });
  it('caps at n', () => {
    expect(drivingRefs(['PID:0C', 'PID:05', 'PID:0D', 'PID:42'], ['PID:0C', 'PID:05', 'PID:0D', 'PID:42'], 2)).toEqual(['PID:0C', 'PID:05']);
  });
});
