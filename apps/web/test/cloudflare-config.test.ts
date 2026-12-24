import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../cloudflare.config";

type Loaded = {
  worker: {
    name: string;
    domains?: string[];
    assets: { runWorkerFirst: boolean | string[] };
    env: Record<string, unknown>;
  };
};

async function load(env: Record<string, string>): Promise<Loaded["worker"]> {
  for (const name of [
    "TATSUMAKI_NAME_PREFIX",
    "TATSUMAKI_CUSTOM_DOMAINS",
    "TATSUMAKI_CONTENT_DOMAIN",
    "TATSUMAKI_WORKERS_DEV_HOST",
    "CONTROL_PLANE_SERVICE",
  ]) {
    vi.stubEnv(name, env[name] ?? "");
  }
  vi.stubEnv("CLOUDFLARE_D1_DATABASE_ID", "d1-id");
  vi.stubEnv("CLOUDFLARE_OAUTH_KV_NAMESPACE_ID", "kv-id");
  const resolve = config as unknown as (context: {
    mode: string;
  }) => Loaded | Promise<Loaded>;
  return (await resolve({ mode: "cf" })).worker;
}

describe("cloudflare.config.ts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("derives every resource name from the prefix", async () => {
    const worker = await load({ TATSUMAKI_NAME_PREFIX: "example" });

    expect(worker.name).toBe("example");
    expect(worker.env.DB).toMatchObject({ name: "example-db", id: "d1-id" });
    expect(worker.env.ARTIFACTS).toMatchObject({ name: "example-artifacts" });
    expect(worker.env).not.toHaveProperty("CONTROL_PLANE");
    expect(worker.assets.runWorkerFirst).toEqual(["/", "/index.html"]);
  });

  it("refuses to build without a prefix", async () => {
    await expect(load({})).rejects.toThrow("TATSUMAKI_NAME_PREFIX");
  });

  it("runs the Worker first for every request when the content host is split (ADR-0012)", async () => {
    const worker = await load({
      TATSUMAKI_NAME_PREFIX: "example",
      TATSUMAKI_CUSTOM_DOMAINS: "app.example.com",
      TATSUMAKI_CONTENT_DOMAIN: "content.example.net",
    });

    expect(worker.assets.runWorkerFirst).toBe(true);
    expect(worker.domains).toEqual(["app.example.com", "content.example.net"]);
    expect(worker.env.ARTIFACT_CONTENT_ORIGIN).toMatchObject({
      value: "https://content.example.net",
    });
    expect(worker.env.ARTIFACT_APP_ORIGIN).toMatchObject({
      value: "https://app.example.com",
    });
  });

  it("requires an app host when only the content domain is given", async () => {
    await expect(
      load({
        TATSUMAKI_NAME_PREFIX: "example",
        TATSUMAKI_CONTENT_DOMAIN: "content.example.net",
      }),
    ).rejects.toThrow("TATSUMAKI_WORKERS_DEV_HOST");
  });

  it("adds the Control Plane binding only when a service is named", async () => {
    const worker = await load({
      TATSUMAKI_NAME_PREFIX: "example",
      CONTROL_PLANE_SERVICE: "example-backend",
    });

    expect(worker.env.CONTROL_PLANE).toBeDefined();
    expect(worker.env.ENTITLEMENT_MODE).toMatchObject({
      value: "control-plane",
    });
  });
});
