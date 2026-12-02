import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["scripts/lib/**/*.ts", "web/static-server.ts"],
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "reports/coverage",
      // Thresholds only ever go up (beast-quality).
      thresholds: { lines: 85, functions: 85, branches: 75, statements: 85 },
    },
  },
});
