import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const eslintConfig = [
  {
    ignores: ['**/.next/**', '**/node_modules/**', '**/dist/**', '**/coverage/**'],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    files: ['packages/contracts/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ['@briefready/*', 'apps/*', '../../*', 'react', 'next', 'fastify', 'drizzle-orm'],
        },
      ],
    },
  },
  {
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ['@briefready/evaluation', '@briefready/api', '@briefready/web', 'apps/*', 'react', 'next', 'fastify', 'drizzle-orm'],
        },
      ],
    },
  },
  {
    files: ['packages/evaluation/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ['@briefready/api', '@briefready/web', 'apps/*', 'react', 'next', 'fastify'],
        },
      ],
    },
  },
  {
    files: ['apps/api/**/*.ts', 'apps/worker/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ['@briefready/web', '@briefready/evaluation', 'react', 'next'],
        },
      ],
    },
  },
];

export default eslintConfig;
