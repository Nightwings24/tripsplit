import { defineConfig } from 'vitest/config';

// Security rules tests: run with `npm run test:rules` (starts the Firestore emulator).
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    fileParallelism: false,
  },
});
