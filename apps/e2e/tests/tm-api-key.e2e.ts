import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect } from "e2e";
import { test } from "../support/fixtures.ts";
import {
  CLI,
  createProject,
  issueKey,
  READ,
  register,
  WRITE,
} from "../support/flows.ts";

test("an API key gives tm only what it was issued for, until expiry or revocation", {
  timeout: 300_000,
}, async ({
  // `newcomer` signs the browser in, though its value is not needed here.
  app,
  screen,
  browser,
  newcomer: _newcomer,
  tm,
}) => {
  const page = { app, screen, browser };
  let projectId = "";
  let otherProjectId = "";
  let fullKey = "";

  const openKeys = () => app.open(`/projects/${projectId}/api-keys`);
  const newKey = async (name: string, permissions: string[]) => {
    await openKeys();
    return issueKey(page, name, permissions);
  };
  const storyList = (apiKey: string, project = projectId) =>
    tm(apiKey, "story", "list", "--project", project);
  const createStory = (apiKey: string, title: string) =>
    tm(
      apiKey,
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
  // tm prints "Not logged in" for every rejection, so the reason for one is
  // only visible in the status.
  const statusOf = async (apiKey: string, urlPath: string, body?: object) => {
    const response = await fetch(
      new URL(`/programmatic-api/${urlPath}`, app.baseUrl),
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

  await test.step("an owner issues a key for one of two projects", async () => {
    await register(page);
    otherProjectId = await createProject(page, "other project");
    projectId = await createProject(page, "key project");
    fullKey = await newKey("full", [CLI, READ, WRITE]);
  });

  await test.step("tm works with the key and no browser login", async () => {
    expect((await tm(fullKey, "whoami")).code).toBe(0);
    expect((await createStory(fullKey, "from tm")).code).toBe(0);
    expect(
      (
        await tm(
          fullKey,
          "story",
          "update",
          "--project",
          projectId,
          "1",
          "--title",
          "updated from tm",
        )
      ).code,
    ).toBe(0);
    const got = await tm(fullKey, "story", "get", "--project", projectId, "1");
    expect(got.stdout).toContain("updated from tm");
  });

  await test.step("the key reaches only its own project", async () => {
    expect((await storyList(fullKey, otherProjectId)).code).not.toBe(0);
    expect(await statusOf(fullKey, storiesPath(otherProjectId))).toBe(403);
  });

  await test.step("a key without the write permission only reads", async () => {
    const key = await newKey("read only", [CLI, READ]);
    expect((await storyList(key)).code).toBe(0);
    expect((await createStory(key, "must not exist")).code).not.toBe(0);
    expect(await statusOf(key, storiesPath(), {})).toBe(403);
    expect((await storyList(fullKey)).stdout).not.toContain("must not exist");
  });

  await test.step("a story-only key cannot upload an artifact", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "tm-e2e-artifact-"));
    await writeFile(path.join(directory, "index.html"), "<!doctype html>e2e");
    await writeFile(
      path.join(directory, "tatsumaki-artifact.json"),
      JSON.stringify({ schemaVersion: 1, entrypoint: "index.html" }),
    );
    const result = await tm(
      fullKey,
      "artifact",
      "create",
      "--project",
      projectId,
      "--title",
      "e2e",
      "--path",
      directory,
    );
    await rm(directory, { recursive: true, force: true });
    expect(result.code).not.toBe(0);
    expect(
      await statusOf(fullKey, `v1/projects/${projectId}/artifact-uploads`, {}),
    ).toBe(403);
  });

  await test.step("a key without the CLI permission is not accepted", async () => {
    const key = await newKey("no cli", [READ]);
    expect((await storyList(key)).code).not.toBe(0);
    expect(await statusOf(key, storiesPath())).toBe(401);
  });

  await test.step("MCP does not accept a key", async () => {
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    expect(await statusOf(fullKey, "mcp", list)).toBe(401);
  });

  await test.step("an expired key stops working", async () => {
    const key = await newKey("expiring", [CLI, READ]);
    expect((await storyList(key)).code).toBe(0);

    // The screen cannot issue an expired key, so move the date in the local D1.
    execFileSync(
      "bunx",
      [
        "wrangler",
        "d1",
        "execute",
        "DB",
        "--local",
        "-c",
        "wrangler.dev.toml",
        "--persist-to",
        "test-results/e2e-state",
        "--command",
        "UPDATE project_api_keys SET expires_at = '2000-01-01T00:00:00.000Z' WHERE name = 'expiring'",
      ],
      { cwd: path.resolve(import.meta.dirname, "../../web") },
    );

    expect((await storyList(key)).code).not.toBe(0);
    expect(await statusOf(key, storiesPath())).toBe(401);
    expect((await storyList(fullKey)).code).toBe(0);
  });

  await test.step("a revoked key stops working", async () => {
    await openKeys();
    await screen
      .getByRole("listitem")
      .filter({ has: screen.getByText("full") })
      .getByRole("button", "失効")
      .tap();
    await expect(screen.getByText("full")).toHaveCount(0);
    expect((await storyList(fullKey)).code).not.toBe(0);
    expect(await statusOf(fullKey, storiesPath())).toBe(401);
  });
});
