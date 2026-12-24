import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cloudflareTest,
  readD1Migrations,
} from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsPath = path.join(__dirname, "migrations");
  const migrations = await readD1Migrations(migrationsPath);

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.test.toml" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            ARTIFACT_CONTENT_SIGNING_KEY:
              "test-artifact-content-signing-key-0123456789",
          },
        },
      }),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      exclude: [
        "test/ui-screenshot/**",
        "test/cloudflare-config.test.ts",
        "test/deploy-config.test.ts",
        "test/artifact-r2-access.test.ts",
      ],
      testTimeout: 10_000,
      setupFiles: ["./test/helpers/apply-migrations.ts"],
    },
  };
});
