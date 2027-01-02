import { z } from "zod";
import { hostedRateLimits } from "./hosted-rate-limits";

const configSchema = z
  .object({
    vars: z.record(z.string(), z.unknown()).optional(),
    d1_databases: z
      .array(
        z
          .object({
            binding: z.string(),
            database_id: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
    kv_namespaces: z
      .array(
        z
          .object({ binding: z.string(), id: z.string().optional() })
          .passthrough(),
      )
      .optional(),
    services: z
      .array(z.object({ binding: z.string() }).passthrough())
      .optional(),
  })
  .passthrough();

type DeploymentOverrides = {
  controlPlaneService?: string;
  d1DatabaseId?: string;
  d1DatabaseName?: string;
  oauthKvNamespaceId?: string;
  workerName?: string;
  r2Buckets?: Record<string, string>;
  /** Billing on the hosted service. Unset keeps the Control Plane in charge. */
  entitlementMode?: string;
};

/**
 * The official service's D1 is in APAC, and one request makes several D1 round
 * trips, so the Worker runs near the database instead of near the visitor.
 * Self-hosted databases live elsewhere, so this stays out of wrangler.toml.
 */
const HOSTED_PLACEMENT_REGION = "aws:ap-northeast-1";

const d1IdSchema = z.string().uuid();
const kvIdSchema = z.string().regex(/^[a-f0-9]{32}$/);
const entitlementModes = ["control-plane", "unlimited"];

export function createDeploymentConfig(
  input: unknown,
  overrides: DeploymentOverrides = {},
) {
  const config = configSchema.parse(input);
  const entitlementMode = overrides.entitlementMode ?? "control-plane";
  if (!entitlementModes.includes(entitlementMode)) {
    throw new Error(
      `DEPLOY_ENTITLEMENT_MODE must be one of: ${entitlementModes.join(", ")}.`,
    );
  }
  if (overrides.workerName || overrides.r2Buckets) {
    const buckets = z
      .array(
        z
          .object({ binding: z.string(), bucket_name: z.string() })
          .passthrough(),
      )
      .parse(config.r2_buckets);
    const names = overrides.r2Buckets;
    if (
      !overrides.workerName ||
      !names ||
      ["STORY_ATTACHMENTS", "USER_AVATARS", "ARTIFACTS"].some(
        (name) => !names[name],
      )
    ) {
      throw new Error(
        "Worker name and all R2 bucket names are required together.",
      );
    }
    if (
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(overrides.workerName) ||
      !overrides.controlPlaneService ||
      !overrides.d1DatabaseId ||
      !overrides.d1DatabaseName ||
      !overrides.oauthKvNamespaceId
    ) {
      throw new Error(
        "A valid Worker name and all hosted resource settings are required together.",
      );
    }
    if (
      ["STORY_ATTACHMENTS", "USER_AVATARS", "ARTIFACTS"].some(
        (name) => !buckets.some((bucket) => bucket.binding === name),
      )
    ) {
      throw new Error("Deployment config must contain all R2 bindings.");
    }
    config.name = overrides.workerName;
    config.workers_dev = false;
    config.preview_urls = false;
    config.r2_buckets = buckets.map((bucket) => ({
      ...bucket,
      bucket_name: names[bucket.binding] ?? bucket.bucket_name,
    }));
  }
  const service = overrides.controlPlaneService;
  if (
    service === undefined &&
    overrides.d1DatabaseId === undefined &&
    overrides.oauthKvNamespaceId === undefined
  )
    return config;
  if (service === undefined)
    throw new Error(
      "CONTROL_PLANE_SERVICE is required with hosted resource IDs.",
    );
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(service)) {
    throw new Error("CONTROL_PLANE_SERVICE must be a valid Worker name.");
  }
  const d1DatabaseId = overrides.d1DatabaseId
    ? d1IdSchema.parse(overrides.d1DatabaseId)
    : undefined;
  const oauthKvNamespaceId = overrides.oauthKvNamespaceId
    ? kvIdSchema.parse(overrides.oauthKvNamespaceId)
    : undefined;
  const d1Databases = config.d1_databases?.map((binding) =>
    binding.binding === "DB" && d1DatabaseId
      ? {
          ...binding,
          database_id: d1DatabaseId,
          ...(overrides.d1DatabaseName
            ? { database_name: overrides.d1DatabaseName }
            : {}),
        }
      : binding,
  );
  const kvNamespaces = config.kv_namespaces?.map((binding) =>
    binding.binding === "OAUTH_KV" && oauthKvNamespaceId
      ? { ...binding, id: oauthKvNamespaceId }
      : binding,
  );
  if (!d1Databases?.some((binding) => binding.binding === "DB"))
    throw new Error("Deployment config must contain the DB binding.");
  if (!d1Databases.some((binding) => binding.database_id))
    throw new Error(
      "CLOUDFLARE_D1_DATABASE_ID is required when DB has no database_id.",
    );
  if (!kvNamespaces?.some((binding) => binding.binding === "OAUTH_KV"))
    throw new Error("Deployment config must contain the OAUTH_KV binding.");
  if (!kvNamespaces.some((binding) => binding.id))
    throw new Error(
      "CLOUDFLARE_OAUTH_KV_NAMESPACE_ID is required when OAUTH_KV has no id.",
    );
  const hosted = hostedRateLimits(String(config.name));
  return {
    ...config,
    placement: { region: HOSTED_PLACEMENT_REGION },
    d1_databases: d1Databases,
    kv_namespaces: kvNamespaces,
    vars: {
      ...config.vars,
      // Both are set on every deploy: `--keep-vars` keeps whatever is omitted.
      ENTITLEMENT_MODE: entitlementMode,
      HOSTED_DEPLOYMENT: "true",
    },
    services: [
      ...(config.services ?? []).filter(
        (binding) => binding.binding !== "CONTROL_PLANE",
      ),
      { binding: "CONTROL_PLANE", service },
    ],
    ratelimits: [
      ...((config.ratelimits as { name: string }[] | undefined) ?? []).filter(
        (limiter) => !hosted.some((entry) => entry.name === limiter.name),
      ),
      ...hosted,
    ],
  };
}

export function deploymentCommands(
  mode: "deploy" | "upload",
  dryRun: boolean,
  configPath: string,
): string[][] {
  const configArgs = ["--config", configPath];
  if (dryRun)
    return [["wrangler", "deploy", ...configArgs, "--dry-run", "--keep-vars"]];
  if (mode === "upload")
    return [["wrangler", "versions", "upload", ...configArgs]];
  return [
    ["wrangler", "d1", "migrations", "apply", "DB", "--remote", ...configArgs],
    ["wrangler", "deploy", ...configArgs, "--keep-vars"],
  ];
}
