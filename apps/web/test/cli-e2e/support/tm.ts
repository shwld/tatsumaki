import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const BINARY = path.resolve(__dirname, "../../../../cli/target/debug/tm");

export type TmResult = { code: number; stdout: string; stderr: string };

/**
 * Runs tm with a home directory of its own, so it cannot read or change the
 * user's config or stored login: the API key is the only credential.
 */
export const createTm = (home: string, baseUrl: string, apiKey: string) => {
  if (!existsSync(BINARY)) {
    throw new Error(`${BINARY} is missing. Run: bash scripts/test-cli-e2e.sh`);
  }
  return (...args: string[]) =>
    new Promise<TmResult>((resolve) => {
      execFile(
        BINARY,
        ["--base-url", baseUrl, "--json", ...args],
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
          const code = error ? Number(error.code ?? 1) : 0;
          resolve({ code, stdout, stderr });
        },
      );
    });
};
