import { bindings, defineConfig, exports, triggers } from "cf/config";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function workerName(variable: string, value: string): string {
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(value)) {
    throw new Error(`${variable} must be a valid Worker name.`);
  }
  return value;
}

export default defineConfig(({ mode }) => {
  // `cf` API commands load this file without a mode and must not fail.
  if (mode === undefined) return {};
  if (mode !== "cf") {
    throw new Error(
      `Unsupported mode: ${mode}. Use --mode cf; wrangler.toml is still what builds without it.`,
    );
  }

  // No default: a forgotten prefix would deploy over an existing installation.
  const name = workerName(
    "TATSUMAKI_NAME_PREFIX",
    requiredEnv("TATSUMAKI_NAME_PREFIX"),
  );
  const domains = (process.env.TATSUMAKI_CUSTOM_DOMAINS ?? "")
    .split(",")
    .map((domain) => domain.trim())
    .filter(Boolean);
  const contentDomain = process.env.TATSUMAKI_CONTENT_DOMAIN;
  const appHost = contentDomain
    ? (domains[0] ?? requiredEnv("TATSUMAKI_WORKERS_DEV_HOST"))
    : undefined;
  const routes = contentDomain ? [...domains, contentDomain] : domains;
  const controlPlane = process.env.CONTROL_PLANE_SERVICE;

  return {
    worker: {
      name,
      compatibilityDate: "2025-03-05",
      compatibilityFlags: [
        "global_fetch_strictly_public",
        "nodejs_compat",
        // Better Auth の redirect を、未処理の rejection と誤って報告しないため。
        "unhandled_rejection_after_microtask_checkpoint",
      ],
      entrypoint: "src/index.ts",
      workersDev: true,
      ...(routes.length > 0 ? { domains: routes } : {}),
      observability: {
        enabled: true,
        headSamplingRate: 1,
        // Invocation logs record request URLs, which carry artifact capability tokens and story search text.
        logs: { invocationLogs: false },
      },
      assets: {
        // A content host must not serve static assets (ADR-0012).
        runWorkerFirst: contentDomain ? true : ["/", "/index.html"],
      },
      triggers: [triggers.scheduled({ schedule: "0 * * * *" })],
      env: {
        DB: bindings.d1({
          name: `${name}-db`,
          id: requiredEnv("CLOUDFLARE_D1_DATABASE_ID"),
        }),
        OAUTH_KV: bindings.kv({
          id: requiredEnv("CLOUDFLARE_OAUTH_KV_NAMESPACE_ID"),
        }),
        STORY_ATTACHMENTS: bindings.r2({ name: `${name}-story-attachments` }),
        USER_AVATARS: bindings.r2({ name: `${name}-user-avatars` }),
        ARTIFACTS: bindings.r2({ name: `${name}-artifacts` }),
        PLANNING_POKER_DO: bindings.durableObject({
          worker: name,
          exportName: "PlanningPokerDO",
        }),
        STORY_MAP_DO: bindings.durableObject({
          worker: name,
          exportName: "StoryMapDO",
        }),
        ASSETS: bindings.assets(),
        ...(contentDomain
          ? {
              ARTIFACT_CONTENT_ORIGIN: bindings.text(
                `https://${contentDomain}`,
              ),
              ARTIFACT_APP_ORIGIN: bindings.text(`https://${appHost}`),
            }
          : {}),
        ...(controlPlane
          ? {
              CONTROL_PLANE: bindings.worker({
                worker: workerName("CONTROL_PLANE_SERVICE", controlPlane),
              }),
              ENTITLEMENT_MODE: bindings.text("control-plane"),
              HOSTED_DEPLOYMENT: bindings.text("true"),
            }
          : {}),
      },
      exports: {
        PlanningPokerDO: exports.durableObject({ storage: "sqlite" }),
        StoryMapDO: exports.durableObject({ storage: "sqlite" }),
      },
    },
  };
});
