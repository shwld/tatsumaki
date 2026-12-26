import { createPrivateKey, createSign } from "node:crypto";
import { TEST_KEY_ID, TEST_PRIVATE_JWK } from "../../helpers/access-test-key";

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** The header Cloudflare Access would add for the signed-in project owner. */
export const ownerAccessHeaders = () => {
  const signingInput = `${encode({ alg: "RS256", typ: "JWT", kid: TEST_KEY_ID })}.${encode(
    {
      iss: "https://test-team.cloudflareaccess.com",
      aud: ["test-access-audience"],
      exp: Math.floor(Date.now() / 1000) + 600,
      sub: "e2e|owner",
      email: "owner@localhost.test",
    },
  )}`;
  const signature = createSign("RSA-SHA256")
    .update(signingInput)
    .sign(createPrivateKey({ key: TEST_PRIVATE_JWK, format: "jwk" }))
    .toString("base64url");
  return { "Cf-Access-Jwt-Assertion": `${signingInput}.${signature}` };
};
