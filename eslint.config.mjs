import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // the admin, feedback and meeting-day browser-test servers' copies of the build (playwright.config.ts)
    ".next-e2e-admin/**",
    ".next-e2e-feedback/**",
    ".next-e2e-day/**",
    ".next-e2e-twostep/**",
  ]),
]);

export default eslintConfig;
