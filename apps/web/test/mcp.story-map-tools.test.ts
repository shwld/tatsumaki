import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { D1ProjectRepository } from "../src/infrastructure/db/repositories/d1-project-repository";
import { handleMcpRequest } from "../src/presentation/routes/mcp";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import { projectUsage } from "./helpers/project-usage";

const OWNER = { sub: "github|test-user", email: "tester@example.com" };
const VIEWER = { sub: "github|viewer", email: "viewer@example.com" };
const STRANGER = "github|stranger";

type Bindings = Parameters<typeof handleMcpRequest>[1];

describe("MCP story map tools", () => {
  let projectId: string;

  async function callTool(
    name: string,
    args: Record<string, unknown> = {},
    {
      as = OWNER.sub,
      bindings = env as unknown as Bindings,
    }: { as?: string; bindings?: Bindings } = {},
  ) {
    const response = await handleMcpRequest(
      new Request("https://localhost/programmatic-api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-03-26",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: name,
          method: "tools/call",
          params: { name, arguments: { projectId, ...args } },
        }),
      }),
      bindings,
      { id: as } as Parameters<typeof handleMcpRequest>[2],
    );
    const raw = await response.text();
    const data = raw.startsWith("{")
      ? raw
      : raw
          .split("\n")
          .filter((line) => line.startsWith("data: "))
          .map((line) => line.slice("data: ".length))
          .join("\n");
    const { result } = JSON.parse(data) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    const text = result.content[0]!.text;
    return {
      isError: result.isError === true,
      text,
      json: () => {
        expect(result.isError, text).not.toBe(true);
        return JSON.parse(text);
      },
    };
  }

  const createMap = async (title = "Onboarding"): Promise<string> =>
    (await callTool("create_story_map", { title })).json().storyMap.id;

  const readMap = async (mapId: string) =>
    (await callTool("get_story_map", { mapId })).json().structure;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    const created = await SELF.fetch("https://localhost/api/projects", {
      method: "POST",
      headers: {
        ...(await createAuthHeaders(OWNER)),
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Maps" }),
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

  it("creates, lists, reads and updates a map", async () => {
    const mapId = await createMap();
    expect((await readMap(mapId)).map).toMatchObject({
      id: mapId,
      title: "Onboarding",
      achievementGoal: "",
    });

    (
      await callTool("update_story_map", { mapId, achievementGoal: "Activate" })
    ).json();
    expect((await readMap(mapId)).map).toMatchObject({
      title: "Onboarding",
      achievementGoal: "Activate",
    });

    (await callTool("update_story_map", { mapId, title: "Signup" })).json();
    expect((await callTool("list_story_maps")).json().storyMaps).toMatchObject([
      { id: mapId, title: "Signup", achievementGoal: "Activate" },
    ]);
  });

  it("archives and restores a map, rejecting edits while archived", async () => {
    const mapId = await createMap();
    (await callTool("archive_story_map", { mapId })).json();

    expect((await callTool("list_story_maps")).json().storyMaps).toEqual([]);
    expect(
      (await callTool("list_story_maps", { includeArchived: true })).json()
        .storyMaps,
    ).toHaveLength(1);
    const edit = await callTool("update_story_map", { mapId, title: "x" });
    expect(edit.isError).toBe(true);
    expect(edit.text).toContain("archived:");

    (await callTool("restore_story_map", { mapId })).json();
    expect((await readMap(mapId)).map.archivedAt).toBeNull();
  });

  it("rejects invalid input and unknown maps", async () => {
    const mapId = await createMap();
    const blank = await callTool("create_story_map", { title: " " });
    expect(blank.text).toContain("INVALID_INPUT");
    const blankUpdate = await callTool("update_story_map", {
      mapId,
      title: " ",
    });
    expect(blankUpdate.text).toContain("invalid:");
    const empty = await callTool("update_story_map", { mapId });
    expect(empty.text).toContain("Pass title or achievementGoal.");

    for (const name of ["get_story_map", "archive_story_map"]) {
      const missing = await callTool(name, { mapId: "missing" });
      expect(missing.text, name).toContain("STORY_MAP_NOT_FOUND");
    }
    expect((await readMap(mapId)).map.title).toBe("Onboarding");
  });

  it("lets viewers read but not write, and hides the project from others", async () => {
    const mapId = await createMap();
    const asViewer = { as: VIEWER.sub };

    expect((await callTool("get_story_map", { mapId }, asViewer)).isError).toBe(
      false,
    );
    const created = await callTool(
      "create_story_map",
      { title: "x" },
      asViewer,
    );
    expect(created.text).toContain("FORBIDDEN");
    for (const name of ["archive_story_map", "restore_story_map"]) {
      const denied = await callTool(name, { mapId }, asViewer);
      expect(denied.text, name).toContain("forbidden:");
    }
    const stranger = await callTool("list_story_maps", {}, { as: STRANGER });
    expect(stranger.text).toBe("You do not have access to this project.");
  });

  it("refuses writes on a view-only project but still reads", async () => {
    const mapId = await createMap();
    const bindings = {
      ...env,
      ENTITLEMENT_MODE: "control-plane",
      PROJECT_WRITE_ENFORCEMENT: "true",
      CONTROL_PLANE: {
        getProjectUsage: async () => projectUsage("read_only", { projectId }),
      },
    } as unknown as Bindings;

    for (const [name, args] of [
      ["create_story_map", { title: "x" }],
      ["update_story_map", { mapId, title: "x" }],
      ["archive_story_map", { mapId }],
      ["restore_story_map", { mapId }],
    ] as const) {
      const denied = await callTool(name, args, { bindings });
      expect(denied.text, name).toContain("PROJECT_SUSPENDED");
    }
    expect((await callTool("list_story_maps", {}, { bindings })).isError).toBe(
      false,
    );
  });
});
