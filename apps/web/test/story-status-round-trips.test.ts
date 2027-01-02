import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { handleMcpRequest } from "../src/presentation/routes/mcp";
import { issueAccessToken } from "./helpers/cli-auth";
import { countD1 } from "./helpers/count-d1";
import { resetDatabase } from "./helpers/db";
import type { McpBindings } from "./helpers/mcp-tool";
import { createAuthHeaders } from "./helpers/sign-in";

describe("D1 round trips of a story status change", () => {
  let projectId: string;
  let userId: string;

  const context = {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;

  async function call(
    path: string,
    method: string,
    body: unknown,
    headers?: Record<string, string>,
    bindings = env as unknown as McpBindings,
  ) {
    const response = await worker.fetch(
      new Request(`https://localhost${path}`, {
        method,
        headers: {
          ...(headers ?? (await createAuthHeaders())),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
      bindings,
      context,
    );
    expect(response.ok, await response.clone().text()).toBe(true);
    return response;
  }

  beforeEach(async () => {
    await resetDatabase(env.DB);
    const created = await call("/api/projects", "POST", { name: "Trips" });
    projectId = ((await created.json()) as { project: { id: string } }).project
      .id;
    await call(`/api/projects/${projectId}/stories`, "POST", {
      title: "Story",
      type: "feature",
      storyPoint: 1,
    });
    userId = (await env.DB.prepare(
      "SELECT user_id FROM project_members WHERE project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>())!.user_id;
    await env.DB.prepare(
      "INSERT INTO story_owners (story_id, user_id) SELECT id, ? FROM stories",
    )
      .bind(userId)
      .run();
    // The current iteration exists in a real project (the cron creates it).
    await call(`/api/projects/${projectId}/stories`, "POST", {
      title: "Warm up",
      type: "feature",
      storyPoint: 1,
    });
    await call(`/api/projects/${projectId}/stories/2`, "PATCH", {
      status: "Started",
    });
  });

  const measure = async (
    route: "web" | "cli" | "mcp",
    status: string,
  ): Promise<string[]> => {
    const counted = countD1(env.DB);
    const bindings = { ...env, DB: counted.db } as unknown as McpBindings;
    const path = `/projects/${projectId}/stories/1`;
    if (route === "web") {
      await call(`/api${path}`, "PATCH", { status }, undefined, bindings);
    } else if (route === "cli") {
      const token = await issueAccessToken();
      await call(
        `/programmatic-api/v1${path}`,
        "PATCH",
        { status },
        { authorization: `Bearer ${token}` },
        bindings,
      );
    } else {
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
            id: 1,
            method: "tools/call",
            params: {
              name: "update_story_status",
              arguments: { projectId, storyNumber: 1, status },
            },
          }),
        }),
        bindings,
        { id: userId },
      );
      const text = await response.text();
      expect(text).not.toContain('"isError":true');
    }
    return counted.trips;
  };

  // Upper limits: a change that adds a round trip has to raise them on purpose.
  // The web and CLI numbers include signing in.
  it.each([
    ["web", "Started", 10],
    ["web", "Accepted", 19],
    ["cli", "Started", 8],
    ["cli", "Accepted", 22],
    ["mcp", "Started", 7],
    ["mcp", "Accepted", 21],
  ] as const)("%s to %s takes at most %i round trips", async (route, status, limit) => {
    const trips = await measure(route, status);

    expect(trips.length, trips.join("\n")).toBeLessThanOrEqual(limit);
  });
});
