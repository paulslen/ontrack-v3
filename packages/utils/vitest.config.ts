import { defineConfig, mergeConfig } from "vitest/config";
import config from "@repo/vitest-config/node";

/**
 * Vitest configuration for base tests
 * Uses shared Node.js config which excludes Pro test files.
 * Date expectations are written for a fixed timezone; recurring-timezones.test.ts
 * switches TZ itself to cover other offsets.
 */
export default defineConfig(
  mergeConfig(config, {
    test: {
      env: { TZ: "America/Los_Angeles" },
    },
  }),
);
