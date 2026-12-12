import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { setupAccessBindings } from "./helpers/access-jwt";
import { issueTokens } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";

const LEGACY = "https://legacy.example";
const CANONICAL = "https://canonical.example";

const mutableEnv = env as unknown as {
  LEGACY_APP_ORIGIN?: string;
  CANONICAL_APP_ORIGIN?: string;
};

describe("legacy host", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    mutableEnv.LEGACY_APP_ORIGIN = LEGACY;
    mutableEnv.CANONICAL_APP_ORIGIN = CANONICAL;
    return () => {
      delete mutableEnv.LEGACY_APP_ORIGIN;
      delete mutableEnv.CANONICAL_APP_ORIGIN;
    };
  });

  it("redirects browser GETs on the legacy origin with 308", async () => {
    const response = await SELF.fetch(`${LEGACY}/projects/p1?x=1`, {
      redirect: "manual",
    });
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      `${CANONICAL}/projects/p1?x=1`,
    );
  });

  it("keeps the redirect on the canonical origin for double-slash paths", async () => {
    const response = await SELF.fetch(`${LEGACY}//attacker.example/path`, {
      redirect: "manual",
    });
    expect(response.status).toBe(308);
    expect(new URL(response.headers.get("location") ?? "").origin).toBe(
      CANONICAL,
    );
  });

  it.each([
    "/oauth/authorize",
    "/programmatic-api/v1/version",
    "/.well-known/oauth-authorization-server",
  ])("serves %s directly on the legacy origin", async (path) => {
    const response = await SELF.fetch(`${LEGACY}${path}`, {
      redirect: "manual",
    });
    expect(response.status).not.toBe(308);
    expect(response.headers.get("location") ?? "").not.toContain(CANONICAL);
  });

  it("does not redirect POST requests", async () => {
    const response = await SELF.fetch(`${LEGACY}/api/health`, {
      method: "POST",
      redirect: "manual",
    });
    expect(response.status).not.toBe(308);
  });

  it("leaves the canonical origin alone", async () => {
    const response = await SELF.fetch(`${CANONICAL}/api/health`, {
      redirect: "manual",
    });
    expect(response.status).not.toBe(308);
  });

  it("does nothing when the origins are not configured", async () => {
    delete mutableEnv.LEGACY_APP_ORIGIN;
    delete mutableEnv.CANONICAL_APP_ORIGIN;
    const response = await SELF.fetch(`${LEGACY}/api/health`, {
      redirect: "manual",
    });
    expect(response.status).not.toBe(308);
  });

  it("binds tokens to the origin that issued them", async () => {
    const { accessToken } = await issueTokens(
      undefined,
      `${LEGACY}/programmatic-api/v1`,
      LEGACY,
    );
    const headers = { authorization: `Bearer ${accessToken}` };

    const onLegacy = await SELF.fetch(`${LEGACY}/programmatic-api/v1/whoami`, {
      headers,
    });
    expect(onLegacy.status).toBe(200);

    const onCanonical = await SELF.fetch(
      `${CANONICAL}/programmatic-api/v1/whoami`,
      { headers },
    );
    expect(onCanonical.status).toBe(401);
  });
});
