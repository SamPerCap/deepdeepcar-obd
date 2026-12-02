/**
 * ESLint mínimo (auditoría P1-25): TS + reglas de hooks de React. Sin estilo:
 * el formato no se impone aquí (no hay Prettier todavía).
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
    // Los tests usan require() dentro de jest.mock/isolateModules a propósito.
    '@typescript-eslint/no-var-requires': 'off',
    '@typescript-eslint/no-require-imports': 'off',
    // Lo comprueba tsc; en JS-con-TS da falsos positivos con globals de RN.
    'no-undef': 'off',
    // Hermes usa el polyfill 'buffer' 5.x: subarray() devuelve Uint8Array sin readUInt16BE/toString('hex'). Usa slice().
    'no-restricted-properties': ['error', { property: 'subarray', message: "En Hermes devuelve Uint8Array, no Buffer: usa slice()." }]
  },
  overrides: [
    {
      files: ['**/*.test.ts', '**/*.test.tsx'],
      rules: { 'no-restricted-properties': 'off', '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-non-null-assertion': 'off', '@typescript-eslint/no-empty-function': 'off' }
    }
  ],
  ignorePatterns: ['node_modules/', 'android/', 'coverage/', 'dist/']
};
