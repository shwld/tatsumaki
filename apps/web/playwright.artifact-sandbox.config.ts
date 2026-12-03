import { defineConfig, devices } from "@playwright/test";

// The tests talk to a recording proxy; the Worker sits behind it.
const PORT = 8788;
const WORKER_PORT = 8789;
const STATE = "test-results/artifact-sandbox-state";
// ADR-0012: the app is on 127.0.0.1 and the content on localhost, which the
// browser treats as different sites, like two registrable domains.
// Any 32+ character value works: it only signs tokens for this throwaway server.
const SIGNING_KEY = "artifact-sandbox-signing-key-0123456789";

/**
 * Real-browser checks of the artifact sandbox. Unlike the screenshot suite
 * (a Vite preview with mocked APIs), this talks to the actual Worker, because
 * CSP, Fetch Metadata and CORS depend on the headers it really sends.
 *
 * On macOS 27, Firefox needs Full Disk Access; without it, run with
 * CFFIXED_USER_HOME set to an empty scratch directory.
 * https://github.com/microsoft/playwright/issues/42768
 */
export default defineConfig({
  testDir: "./test/artifact-sandbox",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [
        ["github"],
        [
          "html",
          { open: "never", outputFolder: "playwright-report-artifact-sandbox" },
        ],
      ]
    : "list",
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          // The embedding page is a Playwright-fulfilled "public" document and
          // the content site is loopback, which Chrome's Local Network Access
          // checks would refuse. Production serves both from public addresses.
          args: [
            "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests",
            "--site-per-process",
          ],
        },
      },
    },
    {
      name: "firefox",
      testIgnore: "**/artifact-sandbox-main-thread.spec.ts",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      // Playwright's Firefox ships with site isolation (Fission) off; released
      // Firefox has it on. With it on, Playwright cannot drive a cross-site
      // frame, so only the test that does not need to runs here.
      name: "firefox-site-isolation",
      testMatch: "**/artifact-sandbox-main-thread.spec.ts",
      use: {
        ...devices["Desktop Firefox"],
        launchOptions: {
          firefoxUserPrefs: {
            "fission.autostart": true,
            "fission.webContentIsolationStrategy": 1,
          },
        },
      },
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: [
        "(test -d dist/client || bun --bun vite build)",
        `bun -e "require('node:fs').rmSync('${STATE}', { recursive: true, force: true })"`,
        `bunx wrangler d1 migrations apply DB --local -c wrangler.dev.toml --persist-to ${STATE}`,
        `bunx wrangler d1 execute DB --local -c wrangler.dev.toml --persist-to ${STATE} --command "INSERT INTO users (id, display_name, email, access_status) VALUES ('dev|local', 'dev', 'dev@localhost.test', 'allowed')"`,
        `bunx wrangler dev -c wrangler.dev.toml --ip 127.0.0.1 --port ${WORKER_PORT} --persist-to ${STATE} --var ARTIFACT_CONTENT_SIGNING_KEY:${SIGNING_KEY} --var ARTIFACT_APP_ORIGIN:http://127.0.0.1:${PORT} --var ARTIFACT_CONTENT_ORIGIN:http://localhost:${PORT}`,
      ].join(" && "),
      url: `http://127.0.0.1:${WORKER_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      command: `bun test/artifact-sandbox/support/recording-proxy.ts ${PORT} ${WORKER_PORT}`,
      url: `http://127.0.0.1:${PORT}/api/health`,
      // Whatever else answers on this port is not the proxy; fail instead.
      reuseExistingServer: false,
    },
  ],
});
