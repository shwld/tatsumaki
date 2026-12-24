import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "test/cloudflare-config.test.ts",
      "test/deploy-config.test.ts",
      "test/artifact-r2-access.test.ts",
    ],
    environment: "node",
    testTimeout: 10_000,
  },
});
