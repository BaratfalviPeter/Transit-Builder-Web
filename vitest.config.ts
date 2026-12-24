import { defineConfig } from 'vitest/config';

// The simulation's tests (tests/): plain Node, no browser. Long simulated
// times: a test may take several seconds on a slow machine.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], testTimeout: 90_000 },
});
