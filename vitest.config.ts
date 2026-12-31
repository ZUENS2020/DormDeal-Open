import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@dormdeal/contracts": path.join(root, "packages/contracts/src/index.ts"),
      "@dormdeal/domain": path.join(root, "packages/domain/src/index.ts"),
      "@dormdeal/shared": path.join(root, "packages/shared/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "cloudfunctions/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "tests/mysql/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      reportsDirectory: "coverage",
      include: [
        "packages/contracts/src/**/*.ts",
        "packages/domain/src/**/*.ts",
        "cloudfunctions/runtime/**/*.ts",
      ],
      exclude: [
        "packages/*/src/index.ts",
        "packages/domain/src/fixtures/**",
        "**/*.test.ts",
        "**/*.test 2.ts",
        "**/* 2.ts",
      ],
      thresholds: {
        "packages/contracts/src/**": { lines: 80, branches: 70 },
        // domain 当前基线 75.76 / 63.9；先按棘轮锁底，目标收紧至 80 / 70
        "packages/domain/src/**": { lines: 75, branches: 63 },
      },
    },
  },
});
