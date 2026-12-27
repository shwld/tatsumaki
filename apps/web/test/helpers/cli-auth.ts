import { SELF } from "cloudflare:test";
import { expect } from "vitest";
import { createAuthHeaders } from "./access-jwt";

/**
 * The client callback URL a consent decision navigates to. The decision is
 * answered with a 200 page, not a 302, so the browser never treats the
 * client's redirect chain as part of the form submission.
 */
export async function decisionRedirect(response: Response) {
  if (response.status !== 200) return null;
  const href = /<a href="([^"]+)"/.exec(await response.text())?.[1];
  return href ? new URL(href.replaceAll("&amp;", "&")) : null;
}

/** Loads the consent page for an authorize URL and submits the decision. */
export async function submitConsent(
  authorizeUrl: URL,
  decision: "approve" | "deny",
  identity?: Parameters<typeof createAuthHeaders>[0],
  origin = "https://localhost",
) {
  const headers = await createAuthHeaders(identity);
  const consentPage = await SELF.fetch(authorizeUrl, {
    headers,
    redirect: "manual",
  });
  expect(consentPage.status).toBe(200);
  const nonce = /name="nonce" value="([^"]+)"/.exec(
    await consentPage.text(),
  )?.[1];
  expect(nonce).toBeTruthy();
  return SELF.fetch(`${origin}/oauth/authorize`, {
    method: "POST",
    headers: {
      ...headers,
      origin,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ nonce: nonce ?? "", decision }).toString(),
    redirect: "manual",
  });
}

/** Runs the OAuth authorization-code flow and returns a CLI access token. */
export async function issueAccessToken(
  identity?: Parameters<typeof createAuthHeaders>[0],
  resource = "https://localhost/programmatic-api/v1",
) {
  return (await issueTokens(identity, resource)).accessToken;
}

export async function issueTokens(
  identity?: Parameters<typeof createAuthHeaders>[0],
  resource = "https://localhost/programmatic-api/v1",
  origin = "https://localhost",
  clientName = "tm",
) {
  const response = await SELF.fetch(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: ["https://tm.example/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp",
    }),
  });
  expect(response.status).toBe(201);
  const { client_id } = (await response.json()) as { client_id?: string };
  expect(client_id).toBeTruthy();

  const verifier = "test-verifier-cli-v1";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  const authorizeUrl = new URL(`${origin}/oauth/authorize`);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", client_id ?? "");
  authorizeUrl.searchParams.set("redirect_uri", "https://tm.example/callback");
  authorizeUrl.searchParams.set("scope", "mcp");
  authorizeUrl.searchParams.set("state", "state-cli-v1");
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("resource", resource);

  const authorizeResponse = await submitConsent(
    authorizeUrl,
    "approve",
    identity,
    origin,
  );
  const redirectUrl = await decisionRedirect(authorizeResponse);
  const code = redirectUrl?.searchParams.get("code");
  expect(code).toBeTruthy();

  const tokenResponse = await SELF.fetch(`${origin}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client_id ?? "",
      code: code ?? "",
      redirect_uri: "https://tm.example/callback",
      code_verifier: verifier,
    }).toString(),
  });
  expect(tokenResponse.status).toBe(200);
  const { access_token, refresh_token } = (await tokenResponse.json()) as {
    access_token?: string;
    refresh_token?: string;
  };
  expect(access_token).toBeTruthy();
  expect(refresh_token).toBeTruthy();
  return {
    accessToken: access_token ?? "",
    refreshToken: refresh_token ?? "",
    clientId: client_id ?? "",
  };
}
