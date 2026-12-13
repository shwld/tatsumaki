import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanupArtifacts } from "../src/application/usecases/artifacts/cleanup-artifacts";
import { D1ArtifactCleanupRepository } from "../src/infrastructure/db/repositories/d1-artifact-cleanup-repository";
import { D1ProjectRepository } from "../src/infrastructure/db/repositories/d1-project-repository";
import { R2ArtifactObjectStore } from "../src/infrastructure/storage/r2-artifact-object-store";
import { handleMcpRequest } from "../src/presentation/routes/mcp";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller, type McpBindings } from "./helpers/mcp-tool";
import { projectUsage } from "./helpers/project-usage";

const OWNER = { sub: "github|test-user", email: "tester@example.com" };
const VIEWER = { sub: "github|viewer", email: "viewer@example.com" };
const STRANGER = "github|stranger";

const HTML = "<p>こんにちは</p>";
const PNG_BASE64 = "iVBORw0KGgoA/w==";

describe("MCP artifact file tools", () => {
  let projectId: string;
  const callTool = createMcpToolCaller(() => projectId, OWNER.sub);

  const site = (html = HTML) => ({
    entrypoint: "index.html",
    files: [
      { path: "index.html", content: html },
      { path: "img/a b.png", content: PNG_BASE64, encoding: "base64" },
    ],
  });

  const create = (
    args: Record<string, unknown> = {},
    options: Parameters<typeof callTool>[2] = {},
  ) =>
    callTool(
      "create_artifact",
      { title: "Demo", idempotencyKey: "create-1", ...site(), ...args },
      options,
    );

  const listArtifacts = async () =>
    (await callTool("list_artifacts")).json().artifacts;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    const created = await SELF.fetch("https://localhost/api/projects", {
      method: "POST",
      headers: {
        ...(await createAuthHeaders(OWNER)),
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Artifacts" }),
    });
    projectId = ((await created.json()) as { project: { id: string } }).project
      .id;
    await SELF.fetch("https://localhost/api/auth/me", {
      headers: await createAuthHeaders(VIEWER),
    });
    await new D1ProjectRepository(env.DB).upsertMember({
      projectId,
      userId: VIEWER.sub,
      role: "viewer",
    });
  });

  it("publishes text and binary files and reads a chosen version back", async () => {
    const created = (await create()).json();
    const { artifactId } = created;
    const latestUrl = `https://localhost/projects/${projectId}/artifacts/${artifactId}`;
    expect(created).toEqual({
      artifactId,
      version: 1,
      noop: false,
      latestUrl,
      versionUrl: `${latestUrl}/versions/1`,
    });

    const updated = (
      await callTool("publish_artifact_version", {
        artifactId,
        baseVersion: 1,
        idempotencyKey: "update-1",
        ...site("<p>v2</p>"),
      })
    ).json();
    expect(updated).toMatchObject({ version: 2, noop: false });

    const first = (
      await callTool("get_artifact_version", { artifactId, version: 1 })
    ).json();
    expect(first.version).toMatchObject({
      version: 1,
      versionUrl: `${latestUrl}/versions/1`,
    });
    expect(first.files.map((file: { path: string }) => file.path)).toEqual([
      "img/a b.png",
      "index.html",
    ]);

    const read = async (path: string, version?: number) =>
      (
        await callTool(
          "read_artifact_file",
          { artifactId, path, version },
          { as: VIEWER.sub },
        )
      ).json();
    expect(await read("index.html", 1)).toMatchObject({
      version: 1,
      encoding: "utf-8",
      content: HTML,
    });
    expect(await read("index.html")).toMatchObject({
      version: 2,
      content: "<p>v2</p>",
    });
    expect(await read("img/a b.png")).toMatchObject({
      contentType: "image/png",
      encoding: "base64",
      content: PNG_BASE64,
    });
  });

  it("creates no version for unchanged files and refuses a stale base version", async () => {
    const { artifactId } = (await create()).json();
    const publish = (html: string, baseVersion: number, key: string) =>
      callTool("publish_artifact_version", {
        artifactId,
        baseVersion,
        idempotencyKey: key,
        ...site(html),
      });

    expect((await publish(HTML, 1, "same")).json()).toMatchObject({
      version: 1,
      noop: true,
    });
    (await publish("<p>v2</p>", 1, "next")).json();
    const stale = await publish("<p>late</p>", 1, "stale");
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain("BASE_VERSION_CONFLICT");
  });

  it("answers a repeated call with the version already published", async () => {
    const first = (await create()).json();
    expect((await create()).json()).toEqual(first);
    expect(await listArtifacts()).toHaveLength(1);

    const reused = await create({ title: "Other" });
    expect(reused.text).toContain("IDEMPOTENCY_KEY_REUSED");
  });

  it("resumes after a storage failure, and cleanup reclaims an abandoned upload", async () => {
    let puts = 0;
    const failingSecondPut = {
      ...env,
      ARTIFACTS: {
        put: (...args: Parameters<R2Bucket["put"]>) => {
          puts += 1;
          if (puts === 2) throw new Error("R2 is down");
          return env.ARTIFACTS!.put(...args);
        },
      },
    } as unknown as McpBindings;
    const failed = await create({}, { bindings: failingSecondPut });
    expect(failed.text).toContain("STORAGE_ERROR");
    expect(await listArtifacts()).toEqual([]);

    puts = 0;
    expect(
      (await create({}, { bindings: failingSecondPut })).json().version,
    ).toBe(1);
    expect(puts).toBe(1);

    puts = 0;
    await create(
      { idempotencyKey: "abandoned", ...site("<p>abandoned</p>") },
      { bindings: failingSecondPut },
    );
    const summary = await cleanupArtifacts(
      new D1ArtifactCleanupRepository(env.DB),
      new R2ArtifactObjectStore(env.ARTIFACTS!),
      {
        now: new Date(Date.now() + 3 * 60 * 60 * 1000),
        sessionBatchSize: 10,
        maxProjectPrefixPages: 1,
        maxRemnantObjects: 10,
      },
    );
    expect(summary).toMatchObject({ expiredSessions: 1, errors: [] });
  });

  it("publishes names that only resemble reserved Windows names", async () => {
    const result = await create({
      files: [
        { path: "index.html", content: HTML },
        { path: "console.txt", content: "x" },
        { path: "com10.txt", content: "x" },
      ],
    });

    expect(result.isError, result.text).toBeFalsy();
  });

  it("validates paths, contents and sizes before publishing anything", async () => {
    const withFile = (path: string, content = "x", encoding?: string) => ({
      files: [
        { path: "index.html", content: HTML },
        { path, content, encoding },
      ],
    });
    for (const [args, code] of [
      [withFile("../up.html"), "INVALID_PATH"],
      [withFile("/abs.html"), "INVALID_PATH"],
      [withFile(".env"), "SENSITIVE_FILE"],
      [withFile("a?.txt"), "INVALID_PATH"],
      [withFile("aux.txt"), "INVALID_PATH"],
      [withFile("a.exe"), "UNSUPPORTED_MEDIA_TYPE"],
      [withFile("index.html"), "DUPLICATE_PATH"],
      [withFile("a.png", "%%%", "base64"), "INVALID_REQUEST"],
      [withFile("big.txt", "a".repeat(5 * 1024 * 1024)), "TOTAL_TOO_LARGE"],
      // Refused by its length, before it is decoded.
      [
        withFile("huge.png", "%".repeat(11 * 1024 * 1024), "base64"),
        "TOTAL_TOO_LARGE",
      ],
      [
        {
          files: Array.from({ length: 101 }, (_, index) => ({
            path: `${index}.txt`,
            content: "",
          })),
        },
        "TOO_MANY_FILES",
      ],
      [{ entrypoint: "missing.html" }, "INVALID_ENTRYPOINT"],
      [{ title: " " }, "INVALID_REQUEST"],
      [{ idempotencyKey: "" }, "INVALID_REQUEST"],
    ] as const) {
      const result = await create(args);
      expect(result.isError, code).toBe(true);
      expect(result.text, code).toContain(code);
    }
    expect(await listArtifacts()).toEqual([]);
  });

  it("reports unknown versions and files", async () => {
    const { artifactId } = (await create()).json();
    for (const [tool, args, code] of [
      ["get_artifact_version", { artifactId, version: 9 }, "VERSION_NOT_FOUND"],
      [
        "read_artifact_file",
        { artifactId, path: "nope.html" },
        "FILE_NOT_FOUND",
      ],
      [
        "read_artifact_file",
        { artifactId: "missing", path: "index.html" },
        "ARTIFACT_NOT_FOUND",
      ],
      [
        "publish_artifact_version",
        {
          artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
          baseVersion: 1,
          idempotencyKey: "u",
          ...site(),
        },
        "ARTIFACT_NOT_FOUND",
      ],
    ] as const) {
      expect((await callTool(tool, args)).text, tool).toContain(code);
    }
  });

  it("requires membership, a writing role and a writable project", async () => {
    expect((await create({}, { as: VIEWER.sub })).text).toContain("FORBIDDEN");
    expect((await create({}, { as: STRANGER })).text).toBe(
      "You do not have access to this project.",
    );
    const suspended = {
      ...env,
      ENTITLEMENT_MODE: "control-plane",
      PROJECT_WRITE_ENFORCEMENT: "true",
      CONTROL_PLANE: {
        getProjectUsage: async () => projectUsage("read_only", { projectId }),
      },
    } as unknown as Parameters<typeof handleMcpRequest>[1];
    expect((await create({}, { bindings: suspended })).text).toContain(
      "PROJECT_SUSPENDED",
    );
    expect(await listArtifacts()).toEqual([]);
  });
});
