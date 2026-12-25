/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/apps', '<rootDir>/packages'],
  transform: {
    '^.+\\.[tj]sx?$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/apps/web/tsconfig.json',
      },
    ],
  },
  transformIgnorePatterns: [
    'node_modules/(?!(pg-boss|serialize-error|non-error|cron-parser|rrule-temporal)/)',
  ],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/apps/web/src/$1',
    '^@briefready/contracts$': '<rootDir>/packages/contracts/src/index.ts',
    '^@briefready/core/phase6$': '<rootDir>/packages/core/src/phase6.ts',
    '^@briefready/core$': '<rootDir>/packages/core/src/index.ts',
    '^@briefready/evaluation$': '<rootDir>/packages/evaluation/src/index.ts',
  },
  testMatch: ['**/__tests__/**/*.test.ts'],
};
