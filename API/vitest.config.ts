import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Signed-in HTTP tests hash and check a password with scrypt (32 MB, CPU-bound) two or three
    // times in their set-up; on a loaded machine or CI runner that alone can pass vitest's 5 s
    // default. A test that really hangs still fails, just later.
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
