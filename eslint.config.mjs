import eslint from "@eslint/js";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/test-results/**",
      "cloudfunctions/probe-*/**",
      "cloudfunctions/miniapp-api/index.js",
      "cloudfunctions/admin-api/index.js",
      "cloudfunctions/worker/index.js",
      "cloudfunctions/cron/index.js",
      "cloudfunctions/webhook-ingress/index.js",
      "cloudfunctions/**/*.js",
      "scripts/**/*.mjs",
      "WAPP/**",
      "apps/admin-web/dist/**",
      "scripts/gen-tab-icons.mjs",
      ".agents/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
);
