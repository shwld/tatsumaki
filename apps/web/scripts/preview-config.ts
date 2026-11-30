import { z } from "zod";

const inputSchema = z.object({
  databaseId: z.string().uuid(),
  databaseName: z.string().min(1),
  oauthKvNamespaceId: z.string().regex(/^[a-f0-9]{32}$/),
  storyAttachmentsBucket: z.string().min(1),
  userAvatarsBucket: z.string().min(1),
  artifactsBucket: z.string().min(1),
});

export function createPreviewConfig(
  base: Record<string, unknown>,
  input: unknown,
) {
  const resources = inputSchema.parse(input);
  return {
    ...base,
    previews: {
      vars: { CHECKOUT_ENABLED: "false" },
      d1_databases: [
        {
          binding: "DB",
          database_name: resources.databaseName,
          database_id: resources.databaseId,
          migrations_dir: "migrations",
        },
      ],
      kv_namespaces: [
        { binding: "OAUTH_KV", id: resources.oauthKvNamespaceId },
      ],
      r2_buckets: [
        {
          binding: "STORY_ATTACHMENTS",
          bucket_name: resources.storyAttachmentsBucket,
        },
        { binding: "USER_AVATARS", bucket_name: resources.userAvatarsBucket },
        { binding: "ARTIFACTS", bucket_name: resources.artifactsBucket },
      ],
      durable_objects: {
        bindings: [
          { name: "PLANNING_POKER_DO", class_name: "PlanningPokerDO" },
          { name: "STORY_MAP_DO", class_name: "StoryMapDO" },
        ],
      },
    },
  };
}
