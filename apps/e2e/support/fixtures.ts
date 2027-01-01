import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test as base } from "@e2e-dev/web";

const BINARY = path.resolve(import.meta.dirname, "../../cli/target/debug/tm");

export type TmResult = { code: number; stdout: string; stderr: string };
export type Tm = (apiKey: string, ...args: string[]) => Promise<TmResult>;

/** A session for that address, from the sign-in entry that only local runs have. */
const signIn = async (baseUrl: string, email: string) => {
  const response = await fetch(new URL("/api/identity/dev-login", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const [pair] = response.headers.getSetCookie()[0]?.split(";") ?? [];
  if (!response.ok || !pair) {
    throw new Error(`Development sign-in failed: ${response.status}`);
  }
  const separator = pair.indexOf("=");
  return {
    name: pair.slice(0, separator),
    value: pair.slice(separator + 1),
  };
};

type Fixtures = {
  /** Signs the browser in as a user nobody has registered yet. */
  newcomer: { email: string };
  /** The real tm binary, with the API key as its only credential. */
  tm: Tm;
};

export const test = base.extend<Fixtures>({
  newcomer: async ({ app, browser }, use) => {
    const email = `${randomUUID()}@localhost.test`;
    const cookie = await signIn(app.baseUrl, email);
    await browser.setCookies([
      {
        ...cookie,
        domain: new URL(app.baseUrl).hostname,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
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
