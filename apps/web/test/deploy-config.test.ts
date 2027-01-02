import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";
import {
  createDeploymentConfig,
  deploymentCommands,
} from "../scripts/deploy-config";
import { createPreviewConfig } from "../scripts/preview-config";
import { hostedRateLimits } from "../scripts/hosted-rate-limits";

describe("preview configuration", () => {
  it("uses dedicated resources and leaves hosted mode unset", () => {
    const config = createPreviewConfig(
      { name: "app" },
      {
        workerName: "example-staging",
        databaseId: "00000000-0000-4000-8000-000000000000",
        databaseName: "preview-db",
        oauthKvNamespaceId: "1".repeat(32),
        storyAttachmentsBucket: "preview-attachments",
        userAvatarsBucket: "preview-avatars",
        artifactsBucket: "preview-artifacts",
      },
    );
    expect(config.previews.vars).toEqual({ CHECKOUT_ENABLED: "false" });
    expect(config.previews.d1_databases[0].database_id).toBe(
      "00000000-0000-4000-8000-000000000000",
    );
    expect(config.previews.kv_namespaces[0].id).toBe("1".repeat(32));
    expect(
      config.previews.r2_buckets.map((entry) => entry.bucket_name),
    ).toEqual(["preview-attachments", "preview-avatars", "preview-artifacts"]);
    expect(config.previews).not.toHaveProperty("services");
    const stagingLimits = hostedRateLimits("example-staging");
    expect(
      config.previews.ratelimits.every((entry) =>
        stagingLimits.every(
          (staging) => staging.namespace_id !== entry.namespace_id,
        ),
      ),
    ).toBe(true);
  });

  it("rejects incomplete resource settings", () => {
    expect(() => createPreviewConfig({}, {})).toThrow();
  });
});

const readTrackedConfig = () =>
  unstable_readConfig({
    config: fileURLToPath(new URL("../wrangler.toml", import.meta.url)),
  });

describe("deployment configuration", () => {
  it("keeps Workers Logs enabled without invocation logs in the hosted config", () => {
    const result = createDeploymentConfig(readTrackedConfig(), {
      controlPlaneService: "control-plane-production",
      d1DatabaseId: "00000000-0000-4000-8000-000000000000",
      oauthKvNamespaceId: "0".repeat(32),
    });
    expect(result.observability).toMatchObject({
      enabled: true,
      head_sampling_rate: 1,
      logs: { invocation_logs: false },
    });
  });

  it("places only the hosted Worker near its database", () => {
    const tracked = readTrackedConfig();
    const hosted = createDeploymentConfig(tracked, {
      controlPlaneService: "control-plane-production",
      d1DatabaseId: "00000000-0000-4000-8000-000000000000",
      oauthKvNamespaceId: "0".repeat(32),
    });
    expect(hosted.placement).toEqual({ region: "aws:ap-northeast-1" });
    expect(createDeploymentConfig(tracked).placement).toEqual(
      tracked.placement,
    );
    expect(tracked.placement).toBeUndefined();
  });

  it("targets the specified Worker and R2 resources for hosted deployment", () => {
    const result = createDeploymentConfig(readTrackedConfig(), {
      workerName: "example-staging",
      controlPlaneService: "example-control-plane-staging",
      d1DatabaseId: "00000000-0000-4000-8000-000000000000",
      d1DatabaseName: "staging-db",
      oauthKvNamespaceId: "1".repeat(32),
      r2Buckets: {
        STORY_ATTACHMENTS: "staging-attachments",
        USER_AVATARS: "staging-avatars",
        ARTIFACTS: "staging-artifacts",
      },
    });
    expect(result.name).toBe("example-staging");
    expect(result.workers_dev).toBe(false);
    expect(result.preview_urls).toBe(false);
    expect(result.r2_buckets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          binding: "STORY_ATTACHMENTS",
          bucket_name: "staging-attachments",
        }),
        expect.objectContaining({
          binding: "USER_AVATARS",
          bucket_name: "staging-avatars",
        }),
        expect.objectContaining({
          binding: "ARTIFACTS",
          bucket_name: "staging-artifacts",
        }),
      ]),
    );
    expect(() =>
      createDeploymentConfig(readTrackedConfig(), {
        workerName: "example-staging",
      }),
    ).toThrow();
  });

  const base = {
    name: "hosted-app",
    main: "src/index.ts",
    vars: { EXISTING: "value" },
    d1_databases: [{ binding: "DB", database_id: "existing" }],
    kv_namespaces: [{ binding: "OAUTH_KV", id: "existing" }],
  };

  it("preserves self-hosted configuration when no service is selected", () => {
    expect(createDeploymentConfig(base)).toEqual(base);
    expect(createDeploymentConfig(base)).not.toHaveProperty("services");
  });

  it("adds only the selected service and mode without mutating base resources", () => {
    const result = createDeploymentConfig(base, {
      controlPlaneService: "control-plane-production",
    });
    expect(result).toEqual({
      ...base,
      placement: { region: "aws:ap-northeast-1" },
      vars: {
        ...base.vars,
        ENTITLEMENT_MODE: "control-plane",
        HOSTED_DEPLOYMENT: "true",
      },
      services: [
        { binding: "CONTROL_PLANE", service: "control-plane-production" },
      ],
      ratelimits: [
        expect.objectContaining({ name: "ONBOARDING_RATE_LIMITER" }),
        expect.objectContaining({ name: "API_KEY_RATE_LIMITER" }),
        expect.objectContaining({ name: "OAUTH_REGISTER_RATE_LIMITER" }),
      ],
    });
    expect(base).not.toHaveProperty("services");
  });

  it("turns billing off on a hosted deployment only when asked", () => {
    const result = createDeploymentConfig(base, {
      controlPlaneService: "control-plane-production",
      entitlementMode: "unlimited",
    });
    expect(result.vars).toEqual({
      ...base.vars,
      ENTITLEMENT_MODE: "unlimited",
      HOSTED_DEPLOYMENT: "true",
    });
    expect(result.services).toEqual([
      { binding: "CONTROL_PLANE", service: "control-plane-production" },
    ]);
  });

  it.each([
    "",
    "Unlimited",
    "self-hosted",
    "free",
  ])("rejects the entitlement mode %j", (entitlementMode) => {
    expect(() =>
      createDeploymentConfig(base, {
        controlPlaneService: "control-plane-production",
        entitlementMode,
      }),
    ).toThrow("DEPLOY_ENTITLEMENT_MODE");
  });

  it("leaves self-hosted configuration alone when a mode is given", () => {
    expect(
      createDeploymentConfig(base, { entitlementMode: "unlimited" }),
    ).toEqual(base);
  });

  it("derives distinct limiter namespaces per Worker", () => {
    const ids = (name: string) =>
      (
        createDeploymentConfig(
          { ...base, name },
          { controlPlaneService: "control-plane-production" },
        ).ratelimits as { namespace_id: string }[]
      ).map((limiter) => limiter.namespace_id);
    const production = ids("tatsumaki");
    const staging = ids("tatsumaki-staging");
    expect(new Set(production).size).toBe(3);
    expect(production.filter((id) => staging.includes(id))).toEqual([]);
  });

  it("keeps unrelated services and replaces the selected binding without duplicates", () => {
    const result = createDeploymentConfig(
      {
        ...base,
        services: [
          { binding: "OTHER", service: "other" },
          { binding: "CONTROL_PLANE", service: "old" },
        ],
      },
      { controlPlaneService: "new-control-plane" },
    );
    expect(result.services).toEqual([
      { binding: "OTHER", service: "other" },
      { binding: "CONTROL_PLANE", service: "new-control-plane" },
    ]);
  });

  it.each([
    "",
    " ",
    "https://example.com",
    "bad\nname",
    "a".repeat(64),
  ])("rejects invalid service %j", (service) => {
    expect(() =>
      createDeploymentConfig(base, { controlPlaneService: service }),
    ).toThrow("valid Worker name");
  });

  it("injects hosted resource IDs without changing binding metadata", () => {
    const result = createDeploymentConfig(
      {
        ...base,
        d1_databases: [{ binding: "DB", database_name: "tatsumaki-db" }],
        kv_namespaces: [{ binding: "OAUTH_KV" }],
      },
      {
        controlPlaneService: "control-plane-production",
        d1DatabaseId: "9f39c036-f69c-48f9-aaa6-dbf2911100c3",
        oauthKvNamespaceId: "37131785b54e42dd9be1231462dd84bc",
      },
    );
    expect(result.d1_databases).toEqual([
      {
        binding: "DB",
        database_name: "tatsumaki-db",
        database_id: "9f39c036-f69c-48f9-aaa6-dbf2911100c3",
      },
    ]);
    expect(result.kv_namespaces).toEqual([
      {
        binding: "OAUTH_KV",
        id: "37131785b54e42dd9be1231462dd84bc",
      },
    ]);
  });

  it("requires hosted resource IDs when the public config omits them", () => {
    const publicConfig = {
      ...base,
      d1_databases: [{ binding: "DB", database_name: "tatsumaki-db" }],
      kv_namespaces: [{ binding: "OAUTH_KV" }],
    };
    expect(() =>
      createDeploymentConfig(publicConfig, {
        controlPlaneService: "control-plane-production",
      }),
    ).toThrow("CLOUDFLARE_D1_DATABASE_ID");
    expect(() =>
      createDeploymentConfig(publicConfig, {
        controlPlaneService: "control-plane-production",
        d1DatabaseId: "9f39c036-f69c-48f9-aaa6-dbf2911100c3",
      }),
    ).toThrow("CLOUDFLARE_OAUTH_KV_NAMESPACE_ID");
  });

  it("rejects malformed hosted resource IDs", () => {
    expect(() =>
      createDeploymentConfig(base, {
        controlPlaneService: "control-plane-production",
        d1DatabaseId: "not-a-uuid",
      }),
    ).toThrow();
    expect(() =>
      createDeploymentConfig(base, {
        controlPlaneService: "control-plane-production",
        oauthKvNamespaceId: "not-a-namespace-id",
      }),
    ).toThrow();
  });

  it.each([
    "deploy",
    "upload",
  ] as const)("never migrates or publishes in %s dry-run", (mode) => {
    expect(deploymentCommands(mode, true, "/tmp/config.json")).toEqual([
      [
        "wrangler",
        "deploy",
        "--config",
        "/tmp/config.json",
        "--dry-run",
        "--keep-vars",
      ],
    ]);
  });

  it("migrates the selected config before deployment, but not before upload", () => {
    expect(deploymentCommands("deploy", false, "config.json")).toEqual([
      [
        "wrangler",
        "d1",
        "migrations",
        "apply",
        "DB",
        "--remote",
        "--config",
        "config.json",
      ],
      ["wrangler", "deploy", "--config", "config.json", "--keep-vars"],
    ]);
    expect(deploymentCommands("upload", false, "config.json")).toEqual([
      ["wrangler", "versions", "upload", "--config", "config.json"],
    ]);
  });
});
