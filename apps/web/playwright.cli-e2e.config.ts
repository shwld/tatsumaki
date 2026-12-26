import { defineConfig, devices } from "@playwright/test";

// The browser talks to the Worker over HTTPS. tm accepts only publicly trusted
// certificates or plain HTTP on loopback, so it goes through a local proxy.
const WORKER_PORT = 8791;
const PROXY_PORT = 8790;
const STATE = "test-results/cli-e2e-state";
// A throwaway certificate, made for each run, that the proxy trusts.
const CERT = `${STATE}/tls.crt`;
const KEY = `${STATE}/tls.key`;

/**
 * Runs the real tm binary against the real Worker (`wrangler dev`, local D1
 * only) with a project API key issued on the web screen.
 * Run it with `bash scripts/test-cli-e2e.sh`; neither CI nor the git hooks do.
 */
export default defineConfig({
  testDir: "./test/cli-e2e",
  testMatch: "**/*.spec.ts",
  workers: 1,
  reporter: "list",
  timeout: 60_000,
  metadata: {
    state: STATE,
    cliBaseUrl: `http://127.0.0.1:${PROXY_PORT}`,
  },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `https://127.0.0.1:${WORKER_PORT}`,
    ignoreHTTPSErrors: true,
    locale: "en-US",
    timezoneId: "UTC",
  },
  webServer: [
    {
      command: [
        "bun --bun vite build",
        `bun -e "require('node:fs').rmSync('${STATE}', { recursive: true, force: true })"`,
        `mkdir -p ${STATE}`,
        `openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout ${KEY} -out ${CERT}`,
        `bunx wrangler d1 migrations apply DB --local -c wrangler.dev.toml --persist-to ${STATE}`,
        `bunx wrangler d1 execute DB --local -c wrangler.dev.toml --persist-to ${STATE} --command "INSERT INTO users (id, display_name, email, access_status) VALUES ('e2e|owner', 'owner', 'owner@localhost.test', 'allowed')"`,
        // An empty DEV_AUTH_EMAIL turns on the OAuthProvider path that tm uses.
        `bunx wrangler dev -c wrangler.dev.toml --ip 127.0.0.1 --port ${WORKER_PORT} --local-protocol https --https-key-path ${KEY} --https-cert-path ${CERT} --persist-to ${STATE} --var DEV_AUTH_EMAIL:`,
      ].join(" && "),
      url: `https://127.0.0.1:${WORKER_PORT}/api/health`,
      ignoreHTTPSErrors: true,
      // The database must be the one this run has just created.
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      command: `bun test/cli-e2e/support/tls-proxy.ts ${PROXY_PORT} ${WORKER_PORT} ${CERT}`,
      url: `http://127.0.0.1:${PROXY_PORT}/api/health`,
      reuseExistingServer: false,
    },
  ],
});
