import { env } from "cloudflare:test";
import { createDb } from "../../src/infrastructure/db/client";
import { usersTable } from "../../src/infrastructure/db/schema/users";
import { TEST_KEY_ID, TEST_PRIVATE_JWK } from "./access-test-key";

const encoder = new TextEncoder();

type JwtOverrides = {
  iss?: string;
  nbf?: number;
  kid?: string;
  aud?: string | string[];
  exp?: number;
  sub?: string;
  email?: string;
};

type SignerState = {
  privateKey: CryptoKey;
};

let signerPromise: Promise<SignerState> | null = null;

export const TEST_ACCESS_AUD = "test-access-audience";
export const TEST_ACCESS_TEAM_DOMAIN = "test-team.cloudflareaccess.com";
export const TEST_ACCESS_ISSUER = `https://${TEST_ACCESS_TEAM_DOMAIN}`;
const TEST_JWKS_JSON =
  '{"keys":[{"key_ops":["verify"],"ext":true,"kty":"RSA","n":"puuPKyVCxnuIEolWMa6tTQCX-MdNi7QAdt7DhB_XOpL9vPD9gZK-3JUhVGHmCvrBFJoaBeu72i5CIQ5uFZi2xkx0_m1Wuzd0Cx3ALWIr1gv3w_n1qEAy88LRa2olF7BB74U5dFvdFZc0i1E40xZc5srcFP2QTsqwwRLX-vNjOgLJ15m_xKlXgNSgzDeIA7YZBMPBnkLbpvkMO8JI3dqzQX3mh1cS41GCQFqM9Wi66fVs-6imzMSLdvfbr3BFbn73NT6R1iaq74fHu-y3JLdk42VLymZxHT7cQMLCoyz9mi61jc0lYpOOh8MomQlFwWwBQOb9SkiwPH-mh4M8JI5cNQ","e":"AQAB","alg":"RS256","kid":"test-access-key","use":"sig"}]}';

export const setupAccessBindings = async (env: {
  ACCESS_AUD?: string;
  ACCESS_JWKS_JSON?: string;
  ACCESS_TEAM_DOMAIN?: string;
}) => {
  env.ACCESS_AUD = TEST_ACCESS_AUD;
  env.ACCESS_JWKS_JSON = TEST_JWKS_JSON;
  env.ACCESS_TEAM_DOMAIN = TEST_ACCESS_TEAM_DOMAIN;
};

export const createAccessJwt = async (overrides: JwtOverrides = {}) => {
  const signer = await getSigner();

  const header = {
    alg: "RS256",
    typ: "JWT",
    kid: overrides.kid ?? TEST_KEY_ID,
  };

  const { kid: _kid, ...claims } = overrides;
  const payload = {
    iss: TEST_ACCESS_ISSUER,
    aud: [TEST_ACCESS_AUD],
    exp: Math.floor(Date.now() / 1000) + 300,
    sub: "github|test-user",
    email: "tester@example.com",
    ...claims,
  };

  const encodedHeader = encodeBase64Url(JSON.stringify(header));
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    signer.privateKey,
    encoder.encode(signingInput),
  );

  const encodedSignature = encodeBase64Url(new Uint8Array(signature));
  return `${signingInput}.${encodedSignature}`;
};

export const createAuthHeaders = async (overrides: JwtOverrides = {}) => {
  const userId = overrides.sub ?? "github|test-user";
  const email = overrides.email ?? "tester@example.com";
  await createDb(env.DB)
    .insert(usersTable)
    .values({
      id: userId,
      displayName: email.split("@")[0] || userId,
      email,
      accessStatus: "allowed",
    })
    .onConflictDoUpdate({
      target: usersTable.id,
      set: { accessStatus: "allowed" },
    });
  return {
    "Cf-Access-Jwt-Assertion": await createAccessJwt(overrides),
  };
};

const getSigner = async (): Promise<SignerState> => {
  if (!signerPromise) {
    signerPromise = createSigner();
  }

  return signerPromise;
};

const createSigner = async (): Promise<SignerState> => {
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    TEST_PRIVATE_JWK,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256",
    },
    true,
    ["sign"],
  );

  return {
    privateKey,
  };
};

const encodeBase64Url = (input: string | Uint8Array) => {
  const bytes =
    typeof input === "string" ? encoder.encode(input) : new Uint8Array(input);

  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
};
