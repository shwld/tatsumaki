import { bindings, defineConfig, exports, triggers } from "cf/config";

const WORKER_NAMES: Record<string, string> = {
  "cf-staging": "tatsumaki-cf-staging",
};

// An ID left out makes `cf deploy` provision a new resource on its own.
function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export default defineConfig(({ mode }) => {
  // `cf` API commands load this file without a mode and must not fail.
  if (mode === undefined) return {};
  const name = WORKER_NAMES[mode];
  if (!name) {
    throw new Error(
      `Unsupported mode: ${mode}. Production is still deployed from wrangler.toml; use --mode cf-staging.`,
    );
  }

  return {
    worker: {
      name,
      compatibilityDate: "2025-03-05",
      compatibilityFlags: ["global_fetch_strictly_public"],
      entrypoint: "src/index.ts",
      observability: {
        enabled: true,
        headSamplingRate: 1,
        // Invocation logs record request URLs, which carry artifact capability tokens and story search text.
        logs: { invocationLogs: false },
      },
      assets: {
        runWorkerFirst: ["/", "/index.html"],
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
      },
      exports: {
        PlanningPokerDO: exports.durableObject({ storage: "sqlite" }),
        StoryMapDO: exports.durableObject({ storage: "sqlite" }),
      },
    },
  };
});
