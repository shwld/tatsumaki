import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { D1ProjectRepository } from "../src/infrastructure/db/repositories/d1-project-repository";
import { handleMcpRequest } from "../src/presentation/routes/mcp";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller } from "./helpers/mcp-tool";
import { projectUsage } from "./helpers/project-usage";
import { publishTestArtifact } from "./helpers/publish-artifact";

const OWNER = { sub: "github|test-user", email: "tester@example.com" };
const VIEWER = { sub: "github|viewer", email: "viewer@example.com" };
const STRANGER = "github|stranger";

type Bindings = Parameters<typeof handleMcpRequest>[1];

describe("MCP artifact tools", () => {
  let projectId: string;
  let artifactId: string;
  const callTool = createMcpToolCaller(() => projectId, OWNER.sub);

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
    ({ artifactId } = await publishTestArtifact(
      projectId,
      [{ path: "index.html", content: "<p>demo</p>" }],
      OWNER,
    ));
  });

  it("lists, reads and lists versions, also for viewers", async () => {
    const as = VIEWER.sub;
    const latestUrl = `https://localhost/projects/${projectId}/artifacts/${artifactId}`;

    expect(
      (await callTool("list_artifacts", {}, { as })).json().artifacts,
    ).toMatchObject([
      { id: artifactId, title: "Demo", latestVersion: 1, latestUrl },
    ]);

    const detail = (
      await callTool("get_artifact", { artifactId }, { as })
    ).json();
    expect(detail.latestVersion).toMatchObject({
      version: 1,
      entrypoint: "index.html",
      versionUrl: `${latestUrl}/versions/1`,
    });
    expect(detail).not.toHaveProperty("files");
    expect(
      (
        await callTool("get_artifact", { artifactId, files: true }, { as })
      ).json().files,
    ).toMatchObject([{ path: "index.html", contentType: expect.any(String) }]);

    expect(
      (await callTool("list_artifact_versions", { artifactId }, { as })).json()
        .versions,
    ).toMatchObject([{ version: 1, versionUrl: `${latestUrl}/versions/1` }]);
  });

  it("changes the title, archives and restores", async () => {
    expect(
      (
        await callTool("update_artifact", { artifactId, title: " Renamed " })
      ).json().artifact,
    ).toMatchObject({ title: "Renamed", latestVersion: 1 });

    (await callTool("archive_artifact", { artifactId })).json();
    expect((await callTool("list_artifacts")).json().artifacts).toEqual([]);
    expect(
      (await callTool("list_artifacts", { archived: true })).json().artifacts,
    ).toMatchObject([{ id: artifactId, archivedAt: expect.any(String) }]);

    expect(
      (await callTool("unarchive_artifact", { artifactId })).json().artifact
        .archivedAt,
    ).toBeNull();
  });

  it("rejects an invalid title and unknown artifacts", async () => {
    const blank = await callTool("update_artifact", {
      artifactId,
      title: " ",
    });
    expect(blank.isError).toBe(true);
    expect(blank.text).toContain("INVALID_REQUEST");

    for (const [tool, args] of [
      ["get_artifact", {}],
      ["list_artifact_versions", {}],
      ["update_artifact", { title: "x" }],
      ["archive_artifact", {}],
      ["unarchive_artifact", {}],
    ] as const) {
      const unknown = await callTool(tool, { ...args, artifactId: "missing" });
      expect(unknown.isError, tool).toBe(true);
      expect(unknown.text, tool).toContain("ARTIFACT_NOT_FOUND");
    }
  });

  it("keeps viewers read-only and hides the project from non-members", async () => {
    for (const [tool, args] of [
      ["update_artifact", { title: "x" }],
      ["archive_artifact", {}],
      ["unarchive_artifact", {}],
    ] as const) {
      const viewer = await callTool(
        tool,
        { ...args, artifactId },
        { as: VIEWER.sub },
      );
      expect(viewer.text, tool).toContain("FORBIDDEN");
    }
    const stranger = await callTool(
      "get_artifact",
      { artifactId },
      { as: STRANGER },
    );
    expect(stranger.text).toBe("You do not have access to this project.");
  });

  it("blocks writes but not reads while the project is suspended", async () => {
    const suspended = {
      ...env,
      ENTITLEMENT_MODE: "control-plane",
      PROJECT_WRITE_ENFORCEMENT: "true",
      CONTROL_PLANE: {
        getProjectUsage: async () => projectUsage("read_only", { projectId }),
      },
    } as unknown as Bindings;

    const write = await callTool(
      "archive_artifact",
      { artifactId },
      { bindings: suspended },
    );
    expect(write.text).toContain("PROJECT_SUSPENDED");
    expect(
      (await callTool("get_artifact", { artifactId }, { bindings: suspended }))
        .isError,
    ).toBe(false);
  });
});
