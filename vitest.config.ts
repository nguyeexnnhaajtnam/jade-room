import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'apps/web',
      { test: { name: 'packages', environment: 'node', include: ['packages/*/test/**/*.test.ts'] } },
      { test: { name: 'server', environment: 'node', pool: 'forks', include: ['apps/server/test/**/*.test.ts'], testTimeout: 30000, hookTimeout: 30000 } },
    ],
  },
});
