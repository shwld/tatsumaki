import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unstable_readConfig } from "wrangler";
import config from "../cloudflare.config";

type Loaded = {
  worker: {
    name: string;
    compatibilityDate: string;
    compatibilityFlags: string[];
    entrypoint: string;
    domains?: string[];
    assets: { runWorkerFirst: boolean | string[] };
    observability: unknown;
    triggers: { schedule: string }[];
    env: Record<string, { type: string; exportName?: string }>;
    exports: Record<string, { type: string; storage: string }>;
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
    expect(worker.env.HOSTED_DEPLOYMENT).toMatchObject({ value: "true" });
  });
});

// wrangler.toml still deploys the hosted service and runs local development,
// while cloudflare.config.ts deploys self-hosted installations.
describe("cloudflare.config.ts and wrangler.toml", () => {
  const path = fileURLToPath(new URL("../wrangler.toml", import.meta.url));
  const wrangler = unstable_readConfig({ config: path });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("has no wrangler.toml section that this comparison ignores", () => {
    const sections = readFileSync(path, "utf8").matchAll(/^\[+([^\]]+)\]+/gm);

    expect([...new Set([...sections].map((match) => match[1]))].sort()).toEqual(
      [
        "assets",
        "d1_databases",
        "durable_objects.bindings",
        "kv_namespaces",
        "migrations",
        "observability",
        "observability.logs",
        "r2_buckets",
        "triggers",
      ],
    );
  });

  it("declares the same bindings", async () => {
    const worker = await load({ TATSUMAKI_NAME_PREFIX: "example" });
    const expected = [
      ...wrangler.d1_databases.map(({ binding }) => [binding, "d1"]),
      ...wrangler.kv_namespaces.map(({ binding }) => [binding, "kv"]),
      ...wrangler.r2_buckets.map(({ binding }) => [binding, "r2"]),
      ...wrangler.durable_objects.bindings.map(({ name }) => [
        name,
        "durable-object",
      ]),
      [wrangler.assets?.binding, "assets"],
      ...Object.keys(wrangler.vars).map((name) => [name, "text"]),
    ];

    expect(
      Object.entries(worker.env)
        .map(([name, { type }]) => [name, type])
        .sort(),
    ).toEqual(expected.sort());
  });

  it("declares the same Durable Object classes", async () => {
    const worker = await load({ TATSUMAKI_NAME_PREFIX: "example" });

    for (const { name, class_name } of wrangler.durable_objects.bindings) {
      expect(worker.env[name]?.exportName).toBe(class_name);
    }
    expect(Object.keys(worker.exports).sort()).toEqual(
      wrangler.migrations
        .flatMap((migration) => migration.new_sqlite_classes ?? [])
        .sort(),
    );
  });

  it("declares the same runtime settings", async () => {
    const worker = await load({ TATSUMAKI_NAME_PREFIX: "example" });

    expect(worker.compatibilityDate).toBe(wrangler.compatibility_date);
    expect(worker.compatibilityFlags).toEqual(wrangler.compatibility_flags);
    expect(path.replace(/wrangler\.toml$/, worker.entrypoint)).toBe(
      wrangler.main,
    );
    expect(worker.assets.runWorkerFirst).toEqual(
      wrangler.assets?.run_worker_first,
    );
    expect(worker.triggers.map(({ schedule }) => schedule)).toEqual(
      wrangler.triggers.crons,
    );
    expect(worker.observability).toMatchObject({
      enabled: wrangler.observability?.enabled,
      headSamplingRate: wrangler.observability?.head_sampling_rate,
      logs: { invocationLogs: wrangler.observability?.logs?.invocation_logs },
    });
  });
});
