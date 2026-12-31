import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
      include: ["services/**/*.ts", "stores/**/*.ts", "utils/**/*.ts", "features/**/*.ts"],
      exclude: ["**/*.test.ts", "mocks/**", "**/*.d.ts"],
    },
  },
});
