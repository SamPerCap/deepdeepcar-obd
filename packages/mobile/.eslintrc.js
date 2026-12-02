/**
 * Minimal ESLint (audit P1-25): TS + React hooks rules. No style rules:
 * formatting is not enforced here (there is no Prettier yet).
 */
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module', ecmaFeatures: { jsx: true } },
  plugins: ['@typescript-eslint', 'react-hooks'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended', 'plugin:react-hooks/recommended'],
  env: { es2022: true, node: true, jest: true },
  rules: {
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    // Tests use require() inside jest.mock/isolateModules on purpose.
    '@typescript-eslint/no-var-requires': 'off',
    '@typescript-eslint/no-require-imports': 'off',
    // tsc checks this; in JS-with-TS it gives false positives with RN globals.
    'no-undef': 'off',
    // Hermes uses the 'buffer' 5.x polyfill: subarray() returns Uint8Array without readUInt16BE/toString('hex'). Use slice().
    'no-restricted-properties': ['error', { property: 'subarray', message: "On Hermes it returns Uint8Array, not Buffer: use slice()." }]
  },
  overrides: [
    {
      files: ['**/*.test.ts', '**/*.test.tsx'],
      rules: { 'no-restricted-properties': 'off', '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-non-null-assertion': 'off', '@typescript-eslint/no-empty-function': 'off' }
    }
  ],
  ignorePatterns: ['node_modules/', 'android/', 'coverage/', 'dist/']
};
