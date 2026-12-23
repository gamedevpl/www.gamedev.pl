import { defineConfig } from 'vitest/config';
// Hermetic: own API plus apps/web/dist, never against a deployment.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/draft-play-link.test.ts'],
    testTimeout: 90_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
