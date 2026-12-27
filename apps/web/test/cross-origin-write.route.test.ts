import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import worker from "../src/index";

const ORIGIN = "https://localhost";

describe("cross-origin writes with cookie authentication", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
  });

  const send = async (
    path: string,
    method: string,
    headers: Record<string, string>,
    body?: string,
  ) =>
    SELF.fetch(`${ORIGIN}${path}`, {
      method,
      headers: { ...(await createAuthHeaders()), ...headers },
      body,
    });

  const createProject = (headers: Record<string, string>) =>
    send(
      "/api/projects",
      "POST",
      headers,
      JSON.stringify({ name: "Alpha Project" }),
    );

  it.each([
    [
      "form post",
      {
        origin: "https://evil.example",
        "content-type": "application/x-www-form-urlencoded",
      },
    ],
    [
      "text/plain JSON",
      { origin: "https://evil.example", "content-type": "text/plain" },
    ],
    ["same-site origin", { origin: "https://app.localhost" }],
    ["another scheme", { origin: "http://localhost" }],
    ["opaque origin", { origin: "null" }],
    ["cross-site fetch metadata", { "sec-fetch-site": "cross-site" }],
  ])("rejects a %s", async (_name, headers) => {
    const response = await createProject(headers);

    expect(response.status).toBe(403);
    const list = await send("/api/projects", "GET", {});
    expect(await list.json()).toMatchObject({ projects: [] });
  });

  it.each([
    ["the same origin", { origin: ORIGIN }],
    ["a client that sends no Origin", {}],
  ])("accepts %s", async (_name, headers) => {
    const response = await createProject(headers);

    expect(response.status).toBe(201);
  });

  it("rejects a cross-origin archive without a body", async () => {
    const response = await send(
      "/api/projects/project-1/stories/1/archive",
      "POST",
      { origin: "https://evil.example" },
    );

    expect(response.status).toBe(403);
  });

  it("guards the programmatic API where it accepts the Access cookie", async () => {
    // Without OAuth, /programmatic-api authenticates with the Access JWT.
    const ctx = {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext;
    const response = await worker.fetch(
      new Request(`${ORIGIN}/programmatic-api/v1/projects/project-1/stories`, {
        method: "POST",
        headers: {
          ...(await createAuthHeaders()),
          origin: "https://evil.example",
        },
        body: "{}",
      }),
      { ...env, OAUTH_KV: undefined },
      ctx,
    );

    expect(response.status).toBe(403);
  });

  it("leaves reads unaffected", async () => {
    const response = await send("/api/projects", "GET", {
      origin: "https://evil.example",
    });

    expect(response.status).toBe(200);
  });
});
