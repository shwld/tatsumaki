import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { resetDatabase } from "./helpers/db";
import { createAuthHeaders } from "./helpers/sign-in";

const context = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext;

// Every entry is a fixed name with a number, a count, a colo or a D1 region.
const HEADER =
  /^total;dur=\d+, d1;dur=\d+;desc="\d+", sql;dur=\d+(\.\d)?, usage;dur=\d+(, colo;desc="[A-Z]{3}")?(, db;desc="[A-Za-z]+(-primary)?")?$/;

describe("Server-Timing of writes", () => {
  let headers: Record<string, string>;

  const call = (path: string, method: string, body?: unknown) =>
    worker.fetch(
      new Request(`https://localhost${path}`, {
        method,
        headers: { ...headers, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env as never,
      context,
    );

  beforeEach(async () => {
    await resetDatabase(env.DB);
    headers = await createAuthHeaders();
  });

  it("reports the waits without anything about the story or the user", async () => {
    const created = await call("/api/projects", "POST", { name: "Trips" });
    const { project } = (await created.json()) as { project: { id: string } };
    await call(`/api/projects/${project.id}/stories`, "POST", {
      title: "Secret title",
      type: "feature",
      storyPoint: 1,
    });

    const response = await call(
      `/api/projects/${project.id}/stories/1`,
      "PATCH",
      { status: "Started" },
    );

    expect(response.status).toBe(200);
    const value = response.headers.get("Server-Timing") ?? "";
    expect(value).toMatch(HEADER);
    const trips = Number(/d1;dur=\d+;desc="(\d+)"/.exec(value)?.[1]);
    expect(trips).toBeGreaterThan(3);
  });

  it("adds nothing to reads", async () => {
    const response = await call("/api/projects", "GET");

    expect(response.headers.get("Server-Timing")).toBeNull();
  });
});
