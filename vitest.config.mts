// Vitest configuration for the pure Node unit tests. Integration tests run separately in the editor host.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000
  }
});
