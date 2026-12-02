/** @type {import('jest').Config} */
module.exports = {
  rootDir: '.',
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/main.ts',
    '!src/**/*.d.ts',
    '!src/infrastructure/database/migrations/**'
  ],
  coverageThreshold: {
    global: { statements: 80, branches: 80, functions: 80, lines: 80 }
  },
  verbose: true,
  projects: [
    {
      displayName: 'backend',
      preset: 'ts-jest',
      testEnvironment: 'node',
      rootDir: '.',
      roots: ['<rootDir>/tests'],
      testMatch: ['**/tests/integration/**/*.test.ts', '**/tests/unit/**/*.test.ts'],
      testPathIgnorePatterns: ['<rootDir>/tests/unit/web_.*\\.test\\.ts$'],
      moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
        '^@shared/(.*)$': '<rootDir>/../shared/src/$1'
      },
      setupFilesAfterEnv: ['<rootDir>/tests/jest.setup.ts']
    },
    {
      displayName: 'web',
      testEnvironment: 'jsdom',
      rootDir: '.',
      roots: ['<rootDir>/tests/unit'],
      testMatch: ['**/tests/unit/web_*.test.ts'],
      transform: {
        '^.+\\.(ts|js)$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.jest-web.json' }]
      },
      moduleFileExtensions: ['ts', 'js', 'json'],
      transformIgnorePatterns: []
    }
  ]
};
