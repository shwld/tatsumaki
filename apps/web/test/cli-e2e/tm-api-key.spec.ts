import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { ownerAccessHeaders } from "./support/access-session";
import { createTm } from "./support/tm";

// The screen is in Japanese, as the app shows it by default.
const CLI = "tm（CLI）からの利用";
const READ = "ストーリーの読み取り";
const WRITE = "ストーリーの書き込み";

// One project and its stories are shared, and later tests revoke and expire keys.
test.describe.configure({ mode: "serial" });
test.use({ extraHTTPHeaders: ownerAccessHeaders() });

const home = mkdtempSync(path.join(tmpdir(), "tm-e2e-"));
let projectId = "";
let otherProjectId = "";
let fullKey = "";

const cli = (apiKey: string) =>
  createTm(home, String(test.info().config.metadata.cliBaseUrl), apiKey);

const createProject = async (page: Page, name: string) => {
  const response = await page.request.post("/api/projects", {
    data: { name },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { project: { id: string } }).project.id;
};

/** Issues a key on the screen an owner uses, and returns the one-time value. */
const issueKey = async (page: Page, name: string, permissions: string[]) => {
  await page.goto(`/projects/${projectId}/api-keys`);
  const boxes = page.getByRole("group", { name: "権限" });
  await expect(boxes).toBeVisible();
  for (const box of await boxes.getByRole("checkbox").all()) {
    await box.uncheck();
  }
  for (const permission of permissions) {
    await boxes.getByRole("checkbox", { name: permission }).check();
  }
  await page.getByRole("textbox", { name: "キー名" }).fill(name);
  await page.getByRole("button", { name: "発行" }).click();
  const value = page.getByText(/^sk_[0-9a-f]{64}$/);
  await expect(value).toBeVisible();
  return (await value.textContent()) as string;
};

const storyList = (apiKey: string, project = projectId) =>
  cli(apiKey)("story", "list", "--project", project);

const createStory = (apiKey: string, title: string) =>
  cli(apiKey)(
    "story",
    "create",
    "--project",
    projectId,
    "--title",
    title,
    "--type",
    "chore",
    "--description",
    "created by the e2e test",
  );

/**
 * What the server answers to the key. tm prints "Not logged in" for every
 * rejection, so the reason for one is only visible in the status.
 */
const statusOf = async (apiKey: string, urlPath: string, body?: object) => {
  const response = await fetch(
    `${test.info().config.metadata.cliBaseUrl}/programmatic-api/${urlPath}`,
    {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: body && JSON.stringify(body),
    },
  );
  return response.status;
};

const storiesPath = (project = projectId) => `v1/projects/${project}/stories`;

test.afterAll(() => rmSync(home, { recursive: true, force: true }));

test("an owner issues keys and prepares two projects", async ({ page }) => {
  projectId = await createProject(page, "cli e2e");
  otherProjectId = await createProject(page, "cli e2e other");
  fullKey = await issueKey(page, "full", [CLI, READ, WRITE]);
});

test("tm works with the key and no browser login", async () => {
  const tm = cli(fullKey);
  expect(await tm("whoami")).toMatchObject({ code: 0 });

  const created = await createStory(fullKey, "from tm");
  expect(created, created.stderr).toMatchObject({ code: 0 });

  const updated = await tm(
    "story",
    "update",
    "--project",
    projectId,
    "1",
    "--title",
    "updated from tm",
  );
  expect(updated, updated.stderr).toMatchObject({ code: 0 });

  const got = await tm("story", "get", "--project", projectId, "1");
  expect(got.stdout).toContain("updated from tm");
  expect((await storyList(fullKey)).stdout).toContain("updated from tm");
});

test("the key reaches only its own project", async () => {
  expect((await storyList(fullKey, otherProjectId)).code).not.toBe(0);
  expect(await statusOf(fullKey, storiesPath(otherProjectId))).toBe(403);
});

test("a key without the write permission only reads", async ({ page }) => {
  const key = await issueKey(page, "read only", [CLI, READ]);
  expect(await storyList(key)).toMatchObject({ code: 0 });
  expect((await createStory(key, "must not exist")).code).not.toBe(0);
  expect(await statusOf(key, storiesPath(), {})).toBe(403);
  expect((await storyList(fullKey)).stdout).not.toContain("must not exist");
});

test("a story-only key cannot upload an artifact", async () => {
  const directory = path.join(home, "artifact");
  mkdirSync(directory);
  writeFileSync(path.join(directory, "index.html"), "<!doctype html>e2e");
  writeFileSync(
    path.join(directory, "tatsumaki-artifact.json"),
    JSON.stringify({ schemaVersion: 1, entrypoint: "index.html" }),
  );
  const result = await cli(fullKey)(
    "artifact",
    "create",
    "--project",
    projectId,
    "--title",
    "e2e",
    "--path",
    directory,
  );
  expect(result.code).not.toBe(0);
  expect(
    await statusOf(fullKey, `v1/projects/${projectId}/artifact-uploads`, {}),
  ).toBe(403);
});

test("a key without the CLI permission is not accepted", async ({ page }) => {
  const key = await issueKey(page, "no cli", [READ]);
  expect((await storyList(key)).code).not.toBe(0);
  expect(await statusOf(key, storiesPath())).toBe(401);
});

test("MCP does not accept a key", async () => {
  const request = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  expect(await statusOf(fullKey, "mcp", request)).toBe(401);
});

test("an expired key stops working", async ({ page }) => {
  const key = await issueKey(page, "expiring", [CLI, READ]);
  expect(await storyList(key)).toMatchObject({ code: 0 });

  // The screen cannot issue an expired key, so move the date in the local D1.
  execFileSync("bunx", [
    "wrangler",
    "d1",
    "execute",
    "DB",
    "--local",
    "-c",
    "wrangler.dev.toml",
    "--persist-to",
    String(test.info().config.metadata.state),
    "--command",
    "UPDATE project_api_keys SET expires_at = '2000-01-01T00:00:00.000Z' WHERE name = 'expiring'",
  ]);

  expect((await storyList(key)).code).not.toBe(0);
  expect(await statusOf(key, storiesPath())).toBe(401);
  expect(await storyList(fullKey)).toMatchObject({ code: 0 });
});

test("a revoked key stops working", async ({ page }) => {
  await page.goto(`/projects/${projectId}/api-keys`);
  await page
    .getByRole("listitem")
    .filter({ has: page.getByText("full", { exact: true }) })
    .getByRole("button", { name: "失効" })
    .click();
  await expect(page.getByText("full", { exact: true })).toHaveCount(0);

  expect((await storyList(fullKey)).code).not.toBe(0);
  expect(await statusOf(fullKey, storiesPath())).toBe(401);
});
