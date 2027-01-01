import { env } from "cloudflare:test";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";
import { vi } from "vitest";
import worker from "../../src/index";

export const ORIGIN = "https://localhost";
const CLIENT_ID = "test-google-client";

export const GOOGLE_ENV = {
  AUTH_METHODS: "google",
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: "test-google-value",
  AUTH_ALLOWED_EMAILS: "@allowed.example",
};

let signer: Promise<{ privateKey: CryptoKey; publicJwk: JWK }> | undefined;
const createSigner = async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  const publicJwk = {
    ...(await exportJWK(pair.publicKey)),
    kid: "google-test",
    alg: "RS256",
  };
  return { privateKey: pair.privateKey, publicJwk };
};

let profile: Record<string, unknown> = {};

/** Google の token endpoint と公開鍵を差し替える。 */
export const mockGoogle = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    signer ??= createSigner();
    const { privateKey, publicJwk } = await signer;
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const idToken = await new SignJWT(profile)
        .setProtectedHeader({ alg: "RS256", kid: "google-test" })
        .setIssuer("https://accounts.google.com")
        .setAudience(CLIENT_ID)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
      return Response.json({
        access_token: "google-access",
        refresh_token: "google-refresh",
        id_token: idToken,
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (url.startsWith("https://www.googleapis.com/oauth2/v3/certs")) {
      return Response.json({ keys: [publicJwk] });
    }
    throw new Error(`unexpected request: ${url}`);
  });

export const request = (
  path: string,
  init: RequestInit = {},
  overrides: Record<string, unknown> = GOOGLE_ENV,
) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }),
    { ...env, ...overrides } as never,
    { waitUntil() {}, passThroughOnException() {} } as never,
  );

export const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

/** Google へ送る応答を受けて、Google から戻ってきた応答を返す。 */
export function returnFromGoogle(
  start: Response,
  claims: Record<string, unknown>,
  {
    headers = {} as Record<string, string>,
    overrides = GOOGLE_ENV as Record<string, unknown>,
  } = {},
) {
  profile = {
    sub: "google-sub-1",
    name: "New Person",
    email: "person@allowed.example",
    email_verified: true,
    // Workspace のアカウント。
    hd: "allowed.example",
    ...claims,
  };
  const state = new URL(start.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  return request(
    `/api/identity/callback/google?code=code&state=${state}`,
    { headers: { ...headers, cookie: cookiesOf(start) } },
    overrides,
  );
}

export const sessionCookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-tm_session="))
    ?.split(";")[0];

export const countRows = async (table: string) =>
  (
    await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{
      n: number;
    }>()
  )?.n;

export const errorOf = (response: Response) =>
  new URL(response.headers.get("location") ?? "", ORIGIN).searchParams.get(
    "error",
  );
