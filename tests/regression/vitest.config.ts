import { defineConfig } from "vitest/config";

// Black-box regression tests: drive the real CLIs in isolated repository copies.
export default defineConfig({
  test: {
    include: ["tests/regression/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 120_000,
  },
});
