import { TOML } from "bun";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPreviewConfig } from "./preview-config";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = join(webDir, `.wrangler-preview-${randomUUID()}.json`);

try {
  const workerName = process.env.PREVIEW_WORKER_NAME;
  if (!workerName || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(workerName)) {
    throw new Error("PREVIEW_WORKER_NAME must be a valid Worker name.");
  }
  const base = TOML.parse(
    await readFile(join(webDir, "wrangler.toml"), "utf8"),
  );
  const config = createPreviewConfig(base, {
    workerName,
    databaseId: process.env.PREVIEW_D1_DATABASE_ID,
    databaseName: process.env.PREVIEW_D1_DATABASE_NAME,
    oauthKvNamespaceId: process.env.PREVIEW_OAUTH_KV_NAMESPACE_ID,
    storyAttachmentsBucket: process.env.PREVIEW_STORY_ATTACHMENTS_BUCKET,
    userAvatarsBucket: process.env.PREVIEW_USER_AVATARS_BUCKET,
    artifactsBucket: process.env.PREVIEW_ARTIFACTS_BUCKET,
  });
  await writeFile(configPath, JSON.stringify(config, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  try {
    const result = spawnSync(
      join(webDir, "node_modules", ".bin", "wrangler"),
      ["preview", "--config", configPath, "--worker-name", workerName],
      { cwd: webDir, stdio: "inherit" },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = result.status ?? 1;
  } finally {
    await unlink(configPath);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
