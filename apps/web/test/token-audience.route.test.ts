import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { setupAccessBindings } from "./helpers/access-jwt";
import { issueTokens } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";

const ISSUER = "https://issuer.example";
const OTHER = "https://other.example";

describe("access token audience", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
  });

  it("binds tokens to the origin that issued them", async () => {
    const { accessToken } = await issueTokens(
      undefined,
      `${ISSUER}/programmatic-api/v1`,
      ISSUER,
    );
    const headers = { authorization: `Bearer ${accessToken}` };

    const onIssuer = await SELF.fetch(`${ISSUER}/programmatic-api/v1/whoami`, {
      headers,
    });
    expect(onIssuer.status).toBe(200);

    const onOther = await SELF.fetch(`${OTHER}/programmatic-api/v1/whoami`, {
      headers,
    });
    expect(onOther.status).toBe(401);
  });
});
