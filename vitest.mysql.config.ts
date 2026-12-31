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
    globalSetup: ["tests/mysql/support/global-setup.ts"],
    include: ["tests/mysql/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    fileParallelism: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
