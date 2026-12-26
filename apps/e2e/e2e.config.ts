import { web } from "@e2e-dev/web";
import type { E2EConfig } from "e2e";

/**
 * Flows against the real Worker (`wrangler dev`, local D1 only): the web
 * screens in a browser and the real tm binary. Only exact locators are used,
 * so no model or API key is needed.
 * Run it with `bash scripts/test-e2e.sh`; neither CI nor the git hooks do.
 */
export default {
  targets: [
    {
      name: "web",
      engine: web(),
      app: {
        url: "http://127.0.0.1:0",
        command: {
          executable: "node",
          args: ["start-server.ts", "{port}"],
          env: { WRANGLER_SEND_METRICS: "false" },
          startupTimeout: 240_000,
          log: ".e2e/logs/app.log",
        },
        readyUrl: "http://127.0.0.1:{port}/api/health",
      },
    },
  ],
  workers: 1,
  // Each test registers its own user, so a retry would find them registered.
  retries: 0,
} satisfies E2EConfig;
