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

  const add = async (
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> => (await callTool(name, args)).json().result.id;

  const ordered = <T extends { position: number }>(items: T[]) =>
    [...items].sort((a, b) => a.position - b.position);

  async function createElements() {
    const mapId = await createMap();
    const activityId = await add("add_story_map_activity", {
      mapId,
      title: "Sign up",
    });
    const taskId = await add("add_story_map_task", {
      mapId,
      activityId,
      title: "Enter email",
    });
    const sliceId = await add("add_story_map_slice", { mapId, title: "MVP" });
    const cardId = await add("add_story_map_card", {
      mapId,
      taskId,
      sliceId,
      ideaTitle: "Magic link",
      note: "Later",
    });
    return { mapId, activityId, taskId, sliceId, cardId };
  }

  it("adds, renames and moves activities, tasks and slices", async () => {
    const { mapId, activityId, taskId, sliceId } = await createElements();
    const activity2 = await add("add_story_map_activity", {
      mapId,
      title: "Pay",
      afterActivityId: activityId,
    });
    const slice2 = await add("add_story_map_slice", { mapId, title: "Next" });

    for (const [name, args] of [
      ["rename_story_map_activity", { activityId, title: "Join" }],
      ["rename_story_map_task", { taskId, title: "Type email" }],
      ["rename_story_map_slice", { sliceId, title: "Beta" }],
      ["move_story_map_activity", { activityId: activity2 }],
      ["move_story_map_task", { taskId, activityId: activity2 }],
      ["move_story_map_slice", { sliceId: slice2, afterSliceId: sliceId }],
    ] as const) {
      (await callTool(name, { mapId, ...args })).json();
    }

    const structure = await readMap(mapId);
    expect(ordered(structure.activities)).toMatchObject([
      { id: activity2, title: "Pay" },
      { id: activityId, title: "Join" },
    ]);
    expect(structure.tasks).toMatchObject([
      { id: taskId, title: "Type email", activityId: activity2 },
    ]);
    expect(ordered(structure.slices)).toMatchObject([
      { id: sliceId, title: "Beta" },
      { id: slice2, title: "Next" },
    ]);
  });

  it("updates, moves and links cards, and deletes elements", async () => {
    const { mapId, activityId, taskId, sliceId, cardId } =
      await createElements();
    (
      await callTool("update_story_map_card", {
        mapId,
        cardId,
        ideaTitle: "Passkey",
      })
    ).json();
    expect((await readMap(mapId)).cards).toMatchObject([
      { id: cardId, ideaTitle: "Passkey", note: "Later", sliceId },
    ]);

    (
      await callTool("move_story_map_card", {
        mapId,
        cardId,
        taskId,
        sliceId: null,
      })
    ).json();
    expect((await readMap(mapId)).cards[0].sliceId).toBeNull();

    (
      await callTool("create_story_from_story_map_card", {
        mapId,
        cardId,
        title: "Passkey sign up",
      })
    ).json();
    const storyId = (await readMap(mapId)).cards[0].storyId;
    expect(storyId).toEqual(expect.any(String));

    const other = await add("add_story_map_card", {
      mapId,
      taskId,
      ideaTitle: "Password",
    });
    const taken = await callTool("set_story_map_card_story", {
      mapId,
      cardId: other,
      storyId,
    });
    expect(taken.text).toContain("story_unavailable:");
    (
      await callTool("set_story_map_card_story", {
        mapId,
        cardId,
        storyId: null,
      })
    ).json();
    (
      await callTool("set_story_map_card_story", {
        mapId,
        cardId: other,
        storyId,
      })
    ).json();

    (await callTool("delete_story_map_card", { mapId, cardId })).json();
    expect((await readMap(mapId)).cards).toMatchObject([{ id: other }]);
    (await callTool("delete_story_map_slice", { mapId, sliceId })).json();
    (await callTool("delete_story_map_task", { mapId, taskId })).json();
    (await callTool("delete_story_map_activity", { mapId, activityId })).json();
    expect(await readMap(mapId)).toMatchObject({
      activities: [],
      tasks: [],
      slices: [],
      cards: [],
    });
  });

  it("rejects invalid element edits", async () => {
    const { mapId, taskId, cardId } = await createElements();
    const failures = [
      [
        "rename_story_map_task",
        { mapId, taskId: "gone", title: "x" },
        "target_gone:",
      ],
      [
        "add_story_map_activity",
        { mapId, title: "x", afterActivityId: "gone" },
        "target_gone:",
      ],
      ["add_story_map_slice", { mapId, title: " " }, "invalid:"],
      [
        "add_story_map_slice",
        { mapId: "missing", title: "x" },
        "STORY_MAP_NOT_FOUND",
      ],
      ["update_story_map_card", { mapId, cardId }, "Pass ideaTitle or note."],
      [
        "create_story_from_story_map_card",
        {
          mapId,
          cardId,
          title: "x",
          isIcebox: true,
          placement: { position: "end" },
        },
        "Do not pass placement with isIcebox.",
      ],
      [
        "create_story_from_story_map_card",
        { mapId, cardId, title: "x", placement: { position: "after" } },
        "invalid:",
      ],
    ] as const;
    for (const [name, args, message] of failures) {
      const failed = await callTool(name, args);
      expect(failed.isError, name).toBe(true);
      expect(failed.text, name).toContain(message);
    }

    (await callTool("archive_story_map", { mapId })).json();
    const archived = await callTool("add_story_map_card", {
      mapId,
      taskId,
      ideaTitle: "x",
    });
    expect(archived.text).toContain("archived:");
  });

  it("refuses element edits by viewers and on view-only projects", async () => {
    const { mapId, taskId } = await createElements();
    const denied = await callTool(
      "add_story_map_card",
      { mapId, taskId, ideaTitle: "x" },
      { as: VIEWER.sub },
    );
    expect(denied.text).toContain("forbidden:");

    const suspended = await callTool(
      "add_story_map_card",
      { mapId, taskId, ideaTitle: "x" },
      {
        bindings: {
          ...env,
          ENTITLEMENT_MODE: "control-plane",
          PROJECT_WRITE_ENFORCEMENT: "true",
          CONTROL_PLANE: {
            getProjectUsage: async () =>
              projectUsage("read_only", { projectId }),
          },
        } as unknown as Bindings,
      },
    );
    expect(suspended.text).toContain("PROJECT_SUSPENDED");
    expect((await readMap(mapId)).cards).toHaveLength(1);
  });
});
