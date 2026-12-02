/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  rootDir: '.',
  roots: ['<rootDir>/src'],
  setupFiles: ['<rootDir>/jest.setup.ts'],
  setupFilesAfterEnv: ['<rootDir>/jest.after-env.ts'],
  testMatch: ['**/*.test.tsx', '**/*.test.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@shared/(.*)$': '<rootDir>/../shared/src/$1'
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg)'
  ],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    // SPEC 0024: exclude files copied verbatim from packages/backend/src (value
    // objects, exceptions, codecs, DI-stripped connector/handler). These are
    // already 100% covered by the backend suite; re-testing here is redundant
    // and would break the 80% gate. The new pipe
    // (react_native_ble_byte_pipe.ts) is NOT excluded — it stays under coverage.
    '!src/core/interfaces/**',
    '!src/core/exceptions/**',
    '!src/core/constants/**',
    '!src/core/value_objects/**',
    '!src/infrastructure/ble/elm327_codec.ts',
    '!src/infrastructure/ble/elm327_errors.ts',
    '!src/infrastructure/ble/elm327_device_connector.ts',
    '!src/infrastructure/uds_handler.ts',
    '!src/infrastructure/uds_constants.ts',
    '!src/infrastructure/did_codec.ts',
    // SPEC 0026: ODX chain copied from packages/backend/src (covered by the
    // backend suite). SPEC 0032 extends schema+strategies with BYTES_LINEAR
    // (no longer verbatim); the extension is exercised directly by
    // odx_formula_strategies.test.ts and the CA4 data-driven suite, so the
    // exclusions below stay. odx_formula_loader.ts is NOT excluded — its own
    // test covers it.
    '!src/infrastructure/odx_translator.ts',
    '!src/infrastructure/odx_formula_schema.ts',
    '!src/infrastructure/odx_formula_strategies.ts',
    // SPEC 0028: PID/DID scanners copied verbatim (de-decorated) from
    // packages/backend/src — already 100% covered by the backend suite. The
    // clipboard wrapper is a thin native-module bridge (expo-clipboard), not
    // testable headless without mocking the native module.
    '!src/infrastructure/obd_pid_scanner.ts',
    '!src/infrastructure/uds_did_scanner.ts',
    '!src/services/clipboard.ts',
    // Environment shim: registers global.Buffer for Hermes. The assignment branch
    // is not exercised in Jest (Node already ships Buffer), and there is no logic to test.
    '!src/polyfills.ts'
  ],
  coverageThreshold: {
    global: {
      statements: 80,
      branches: 80,
      functions: 80,
      lines: 80
    }
  },
  verbose: true
};
