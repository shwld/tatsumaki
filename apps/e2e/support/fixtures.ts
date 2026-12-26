import { execFile } from "node:child_process";
import { createPrivateKey, createSign, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test as base } from "@e2e-dev/web";
import {
  TEST_KEY_ID,
  TEST_PRIVATE_JWK,
} from "../../web/test/helpers/access-test-key.ts";

const BINARY = path.resolve(import.meta.dirname, "../../cli/target/debug/tm");

export type TmResult = { code: number; stdout: string; stderr: string };
export type Tm = (apiKey: string, ...args: string[]) => Promise<TmResult>;

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** The header Cloudflare Access would add for a signed-in user. */
const accessJwt = (sub: string, email: string) => {
  const signingInput = `${encode({ alg: "RS256", typ: "JWT", kid: TEST_KEY_ID })}.${encode(
    {
      iss: "https://test-team.cloudflareaccess.com",
      aud: ["test-access-audience"],
      exp: Math.floor(Date.now() / 1000) + 600,
      sub,
      email,
    },
  )}`;
  const signature = createSign("RSA-SHA256")
    .update(signingInput)
    .sign(createPrivateKey({ key: TEST_PRIVATE_JWK, format: "jwk" }))
    .toString("base64url");
  return `${signingInput}.${signature}`;
};

type Fixtures = {
  /** Signs the browser in as a user nobody has registered yet. */
  newcomer: { email: string };
  /** The real tm binary, with the API key as its only credential. */
  tm: Tm;
};

export const test = base.extend<Fixtures>({
  newcomer: async ({ browser }, use) => {
    const id = randomUUID();
    const email = `${id}@localhost.test`;
    const jwt = accessJwt(`e2e|${id}`, email);
    await browser.route("**/*", async (route) => {
      await route.continue({
        headers: {
          ...route.request.headers,
          "cf-access-jwt-assertion": jwt,
        },
      });
    });
    await use({ email });
  },
  // A home directory of its own: the user's tm config and login stay untouched.
  tm: async ({ app }, use) => {
    const home = await mkdtemp(path.join(tmpdir(), "tm-e2e-"));
    await use(
      (apiKey, ...args) =>
        new Promise<TmResult>((resolve) => {
          execFile(
            BINARY,
            ["--base-url", app.baseUrl.replace(/\/$/, ""), "--json", ...args],
            {
              cwd: home,
              env: {
                PATH: process.env.PATH,
                HOME: home,
                XDG_CONFIG_HOME: path.join(home, ".config"),
                TATSUMAKI_TOKEN: apiKey,
              },
              timeout: 30_000,
            },
            (error, stdout, stderr) => {
              resolve({
                code: error ? Number(error.code ?? 1) : 0,
                stdout,
                stderr,
              });
            },
          );
        }),
    );
    await rm(home, { recursive: true, force: true });
  },
});
