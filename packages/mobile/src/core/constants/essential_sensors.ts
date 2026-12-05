/**
 * Standard J1979 PIDs nearly every petrol/diesel car answers, in preference order
 * (RPM, coolant, module voltage, speed, load, fuel). Defaults for widgets and the
 * no-discovery fallback. They replace the VAG HVAC DIDs, which the real Ibiza 6F
 * engine ECU rejects (NRC 0x31 in every session since 2026-12-02).
 */
export const ESSENTIAL_REFS: readonly string[] = ['PID:0C', 'PID:05', 'PID:42', 'PID:0D', 'PID:04', 'PID:2F'];
