import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";

const SPA_INDEX =
  '<!doctype html><html><head></head><body><div id="root"></div></body></html>';
const META = '<meta name="gtm-container-id" content="GTM-TEST123">';

const mutableEnv = env as unknown as {
  ASSETS?: Fetcher;
  GTM_CONTAINER_ID?: string;
};

async function fetchPage(path: string, signedIn: boolean) {
  const response = await SELF.fetch(`https://localhost${path}`, {
    headers: signedIn ? await createAuthHeaders() : {},
    redirect: "manual",
  });
  return {
    html: await response.text(),
    csp: response.headers.get("content-security-policy") ?? "",
    referrerPolicy: response.headers.get("referrer-policy"),
  };
}

describe("GTM_CONTAINER_ID", () => {
  const originalAssets = mutableEnv.ASSETS;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    mutableEnv.ASSETS = {
      fetch: async () =>
        new Response(SPA_INDEX, {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    } as unknown as Fetcher;
  });

  afterEach(() => {
    mutableEnv.ASSETS = originalAssets;
    delete mutableEnv.GTM_CONTAINER_ID;
  });

  it.each([
    undefined,
    "",
    "G-ABC123",
    'GTM-1"><script>',
    "gtm-abc",
  ])("adds nothing when the ID is %j", async (containerId) => {
    mutableEnv.GTM_CONTAINER_ID = containerId;

    const landing = await fetchPage("/", false);
    expect(landing.html).not.toMatch(/<script|gtm-container-id/);
    expect(landing.csp).toBe(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    expect(landing.referrerPolicy).toBe("strict-origin-when-cross-origin");

    for (const path of ["/", "/projects"]) {
      const app = await fetchPage(path, true);
      expect(app.html).toBe(SPA_INDEX);
      expect(app.csp).toBe(
        "script-src https://localhost/assets/ https://challenges.cloudflare.com; frame-src https://localhost/artifact-content/ https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'",
      );
      expect(app.referrerPolicy).toBeNull();
    }
  });

  it("loads the landing script and allows GTM on the landing page", async () => {
    mutableEnv.GTM_CONTAINER_ID = "GTM-TEST123";

    const landing = await fetchPage("/", false);

    expect(landing.html).toContain(
      `${META}<script src="/assets/landing-analytics.js" defer></script>`,
    );
    expect(landing.csp).toContain(
      "script-src https://localhost/assets/landing-analytics.js https://www.googletagmanager.com;",
    );
    expect(landing.csp).toContain(
      "connect-src https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com;",
    );
    expect(landing.referrerPolicy).toBe("strict-origin");
  });

  it.each([
    "/",
    "/projects",
  ])("passes the ID to the app and allows GTM on %s", async (path) => {
    mutableEnv.GTM_CONTAINER_ID = "GTM-TEST123";

    const app = await fetchPage(path, true);

    expect(app.html).toContain(`<head>${META}</head>`);
    expect(app.csp).toContain(
      "script-src https://localhost/assets/ https://challenges.cloudflare.com https://www.googletagmanager.com;",
    );
    expect(app.referrerPolicy).toBe("strict-origin");
  });

  it("keeps no-referrer on the invitation page", async () => {
    mutableEnv.GTM_CONTAINER_ID = "GTM-TEST123";

    const app = await fetchPage("/invite", true);

    expect(app.referrerPolicy).toBe("no-referrer");
  });
});
