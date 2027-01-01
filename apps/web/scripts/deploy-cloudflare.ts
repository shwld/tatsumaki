import { TOML } from "bun";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createDeploymentConfig, deploymentCommands } from "./deploy-config";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [mode, ...args] = process.argv.slice(2);
let configPath = join(webDir, "wrangler.toml");
let dryRun = false;

try {
  if (mode !== "deploy" && mode !== "upload")
    throw new Error("Expected deploy or upload.");
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dry-run") dryRun = true;
    else if (
      args[i] === "--config" &&
      args[i + 1] &&
      !args[i + 1].startsWith("--")
    ) {
      configPath = resolve(args[++i]);
    } else throw new Error(`Unsupported option: ${args[i]}`);
  }
  const source = await readFile(configPath, "utf8");
  const base = configPath.endsWith(".json")
    ? JSON.parse(source)
    : TOML.parse(source);
  const config = createDeploymentConfig(base, {
    controlPlaneService: process.env.CONTROL_PLANE_SERVICE,
    d1DatabaseId: process.env.CLOUDFLARE_D1_DATABASE_ID,
    d1DatabaseName: process.env.DEPLOY_D1_DATABASE_NAME,
    oauthKvNamespaceId: process.env.CLOUDFLARE_OAUTH_KV_NAMESPACE_ID,
    workerName: process.env.DEPLOY_WORKER_NAME,
    r2Buckets: process.env.DEPLOY_WORKER_NAME
      ? {
          STORY_ATTACHMENTS: process.env.DEPLOY_STORY_ATTACHMENTS_BUCKET ?? "",
          USER_AVATARS: process.env.DEPLOY_USER_AVATARS_BUCKET ?? "",
          ARTIFACTS: process.env.DEPLOY_ARTIFACTS_BUCKET ?? "",
        }
      : undefined,
    entitlementMode: process.env.DEPLOY_ENTITLEMENT_MODE,
  });
  if (
    process.env.WRANGLER_CI_OVERRIDE_NAME &&
    config.name !== process.env.WRANGLER_CI_OVERRIDE_NAME
  ) {
    throw new Error(
      "Build Worker name does not match deployment configuration.",
    );
  }
  const generatedPath = join(
    dirname(configPath),
    `.wrangler-deploy-${randomUUID()}.json`,
  );
  await writeFile(generatedPath, JSON.stringify(config, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  try {
    console.log(
      `Worker: ${config.name}; Control Plane: ${process.env.CONTROL_PLANE_SERVICE ?? "configured in base config or disabled"}; Entitlement mode: ${config.vars?.ENTITLEMENT_MODE ?? "unset"}`,
    );
    for (const [command, ...commandArgs] of deploymentCommands(
      mode,
      dryRun,
      generatedPath,
    )) {
      const executable = join(
        webDir,
        "node_modules",
        ".bin",
        process.platform === "win32" ? `${command}.cmd` : command,
      );
      const result = spawnSync(executable, commandArgs, {
        cwd: webDir,
        stdio: "inherit",
        shell: process.platform === "win32",
      });
      if (result.error) throw result.error;
      if (result.status !== 0)
        throw new Error(
          `${command} ${commandArgs[0]} failed (${result.status ?? result.signal}).`,
        );
    }
  } finally {
    await unlink(generatedPath);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
