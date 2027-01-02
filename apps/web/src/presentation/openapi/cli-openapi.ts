import { STORY_REVIEW_URL_TYPES } from "../../domain/entities/story-review-url";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { STORY_STATUSES, STORY_TYPES } from "../../domain/entities/story";
import type { ArtifactErrorCode } from "../../application/usecases/artifacts/errors";
import { STATUS_BY_CODE } from "../routes/artifacts/responses";
import { getCliVersionCompatibility } from "../../application/usecases/get-cli-version-compatibility";
import { registerDecisionOpenApi } from "./decision-openapi";
import { registerEpicOpenApi } from "./epic-openapi";
import { registerStoryMapOpenApi } from "./story-map-openapi";

const StoryStatusEnumSchema = z
  .enum(STORY_STATUSES)
  .openapi("StoryStatus", { example: "Unstarted" });

const ProjectIdParamSchema = z.object({
  projectId: z
    .string()
    .min(1)
    .openapi({
      param: { name: "projectId", in: "path" },
      example: "project-123",
    }),
});

const StoryByNumberParamsSchema = ProjectIdParamSchema.extend({
  storyNumber: z
    .string()
    .min(1)
    .openapi({ param: { name: "storyNumber", in: "path" }, example: "95" }),
});

const StoryListQuerySchema = z.object({
  status: StoryStatusEnumSchema.optional().openapi({
    param: { name: "status", in: "query" },
  }),
  iterationDateScope: z
    .literal("current")
    .optional()
    .openapi({
      param: { name: "iterationDateScope", in: "query" },
      example: "current",
    }),
  icebox: z
    .literal("true")
    .optional()
    .openapi({
      param: { name: "icebox", in: "query" },
      example: "true",
    }),
  archived: z
    .enum(["exclude", "include", "only"])
    .optional()
    .openapi({ param: { name: "archived", in: "query" } }),
  labelIds: z
    .string()
    .optional()
    .openapi({
      param: { name: "labelIds", in: "query" },
      description:
        "Comma-separated label IDs. Returns stories carrying any of them.",
      example: "01KNCFJZJ0Z74X92QPCE0D9MK8",
    }),
  limit: z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .optional()
    .openapi({
      param: { name: "limit", in: "query" },
      example: "10",
    }),
});

export const StorySummarySchema = z
  .object({
    id: z.string().openapi({ example: "01KNCFJZJ0Z74X92QPCE0D9MK8" }),
    storyNumber: z.number().openapi({ example: 95 }),
    title: z.string().openapi({ example: "CLIを用意する" }),
    status: z.string().openapi({ example: "Started" }),
    type: z.string().openapi({ example: "feature" }),
    isIcebox: z.boolean(),
    archivedAt: z.string().nullable(),
    url: z.string().openapi({
      description: "The story's page in the web app.",
      example:
        "https://tatsumaki.app/projects/01KNCFJZJ0Z74X92QPCE0D9MK8/stories/95",
    }),
  })
  .openapi("StorySummary");

const StoryReviewUrlSchema = z
  .object({
    type: z.enum(STORY_REVIEW_URL_TYPES),
    url: z.string().openapi({ example: "https://github.com/acme/app/pull/1" }),
  })
  .openapi("StoryReviewUrl");

const StoryRelationSchema = z
  .object({
    id: z.string(),
    storyNumber: z.number().openapi({ example: 95 }),
    title: z.string(),
    status: z.string().openapi({ example: "Started" }),
  })
  .openapi("StoryRelation");

export const StoryDetailSchema = StorySummarySchema.extend({
  projectId: z.string(),
  description: z.string().openapi({ example: "## Plan\n..." }),
  statusChangedAt: z.string(),
  completedAt: z.string().nullable(),
  storyPoint: z.number().int().nullable(),
  labels: z.array(z.object({ id: z.string(), name: z.string() })),
  iterationId: z.string().nullable(),
  ownerIds: z.array(z.string()),
  requesterId: z.string().nullable(),
  releaseDate: z.string().nullable(),
  reviewUrls: z.array(StoryReviewUrlSchema),
  position: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  isBlocked: z.boolean().optional(),
  isBlocking: z.boolean().optional(),
  isAwaitingDecision: z.boolean().optional(),
  blockingStories: z.array(StoryRelationSchema).optional(),
  blockedStories: z.array(StoryRelationSchema).optional(),
}).openapi("Story");

const storyDetailExample = (
  overrides: Partial<z.infer<typeof StoryDetailSchema>> = {},
): z.infer<typeof StoryDetailSchema> => ({
  id: "01KNCFJZJ0Z74X92QPCE0D9MK8",
  storyNumber: 95,
  title: "CLIを用意する",
  status: "Started",
  type: "feature",
  projectId: "project-123",
  description: "details",
  statusChangedAt: "2026-01-01 00:00:00",
  completedAt: null,
  storyPoint: null,
  labels: [],
  iterationId: null,
  isIcebox: false,
  archivedAt: null,
  ownerIds: [],
  requesterId: null,
  releaseDate: null,
  reviewUrls: [],
  position: 1,
  createdAt: "2026-01-01 00:00:00",
  updatedAt: "2026-01-01 00:00:00",
  url: "https://tatsumaki.app/projects/project-123/stories/95",
  ...overrides,
});

const StoryGetResponseSchema = z
  .object({
    story: StoryDetailSchema,
  })
  .openapi("StoryGetResponse");

const StoryIterationUnassignResponseSchema = z
  .object({
    story: StoryDetailSchema,
    changed: z.boolean(),
  })
  .openapi("StoryIterationUnassignResponse");

const StoryListResponseSchema = z
  .object({
    stories: z.array(
      StorySummarySchema.extend({
        section: z
          .enum(["Done", "Current", "Backlog", "Icebox"])
          .optional()
          .openapi({
            description:
              "Panel the story belongs to in the UI. Set by listStories only.",
          }),
        iterationNumber: z.number().int().nullable().optional().openapi({
          description:
            "Number of the iteration the story is assigned to. Set by listStories only.",
        }),
      }),
    ),
  })
  .openapi("StoryListResponse");
const StoryPlacementSchema = z
  .discriminatedUnion("position", [
    z.object({ position: z.literal("top") }),
    z.object({ position: z.literal("end") }),
    z.object({
      position: z.enum(["after", "before"]),
      relativeToStoryNumber: z.number().int().min(1),
    }),
  ])
  .openapi("StoryPlacement", {
    description:
      "Where to put a story among the stories outside the Icebox, keeping the others' relative order.",
  });
const ReleaseDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .openapi({
    description:
      "Planned date of a release marker (YYYY-MM-DD, must exist). On update, omit to keep it and send null to clear it.",
    example: "2026-12-01",
  });
const StoryCreateBodySchema = z.object({
  title: z.string(),
  type: z.enum(STORY_TYPES),
  description: z.string(),
  isIcebox: z.boolean().optional(),
  storyPoint: z.number().int().nullable().optional(),
  labelIds: z.array(z.string()).optional(),
  reviewUrls: z.array(StoryReviewUrlSchema).optional(),
  releaseDate: ReleaseDateSchema.optional(),
  placement: StoryPlacementSchema.optional(),
});
const StoryReorderBodySchema = z.union([
  z.object({ orderedIds: z.array(z.string().min(1)).min(1) }),
  z.object({
    storyNumber: z.number().int().min(1),
    placement: StoryPlacementSchema,
  }),
]);
const StoryUpdateBodySchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  type: z.enum(STORY_TYPES).optional(),
  storyPoint: z.number().int().nullable().optional(),
  labelIds: z.array(z.string()).optional(),
  addLabelIds: z.array(z.string()).optional(),
  removeLabelIds: z.array(z.string()).optional(),
  addReviewUrls: z.array(StoryReviewUrlSchema).optional(),
  removeReviewUrls: z.array(z.string()).optional(),
  isIcebox: z.boolean().optional(),
  ownerIds: z.array(z.string()).optional(),
  status: StoryStatusEnumSchema.optional(),
  releaseDate: ReleaseDateSchema.optional(),
  placement: StoryPlacementSchema.optional(),
});
const StoryCommentListQuerySchema = z.object({
  order: z
    .enum(["oldest", "newest"])
    .optional()
    .openapi({ param: { name: "order", in: "query" } }),
  limit: z
    .string()
    .optional()
    .openapi({
      param: { name: "limit", in: "query" },
      description: "Default 30, at most 100",
    }),
  cursor: z
    .string()
    .optional()
    .openapi({
      param: { name: "cursor", in: "query" },
      description: "nextCursor of the previous page, with the same order",
    }),
});
const StoryCommentListResponseSchema = z.object({
  comments: z.array(
    z.object({
      id: z.string(),
      body: z.string(),
      actorName: z.string(),
      agentName: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});
const StoryCommentBodySchema = z.object({
  body: z.string().min(1),
});
const StoryBlockerBodySchema = z.object({
  relation: z.enum(["blockedBy", "blocks"]).openapi({
    description:
      "blockedBy: the story in the path is blocked by the target. blocks: the story in the path blocks the target.",
  }),
  targetStoryId: z.string().min(1).openapi({
    description: "Story number or story id of the other story",
    example: "95",
  }),
});
const StoryBlockerResponseSchema = z
  .object({
    story: StoryDetailSchema,
    relatedStory: StoryDetailSchema,
    changed: z.boolean().openapi({
      description: "False when the blocker was already registered (or absent)",
    }),
  })
  .openapi("StoryBlockerResponse");

/**
 * Codes the artifact routes answer with: the use case errors plus NOT_FOUND
 * from the access guard, which hides whether a project exists.
 */
const ARTIFACT_ERROR_CODES: [string, ...string[]] = [
  ...(Object.keys(STATUS_BY_CODE) as ArtifactErrorCode[]),
  "NOT_FOUND",
] as unknown as [string, ...string[]];
const ArtifactErrorSchema = z
  .object({
    error: z.string(),
    code: z.enum(ARTIFACT_ERROR_CODES),
  })
  .openapi("ArtifactError");

/**
 * The body is described, not typed per operation: the generated Rust client
 * accepts only one distinct response body type per operation, and which codes
 * an operation can return depends on its use case (see ArtifactError).
 */
function artifactErrorResponse(_status: number, summary: string) {
  return { description: `${summary}. Body: ArtifactError` };
}

const ArtifactSchema = z
  .object({
    id: z.string().openapi({ example: "01KNCFJZJ0Z74X92QPCE0D9MK8" }),
    projectId: z.string(),
    title: z.string(),
    archivedAt: z.string().nullable(),
    latestVersion: z.number().int().nullable(),
    createdBy: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("Artifact");
const ArtifactVersionSchema = z
  .object({
    artifactId: z.string(),
    version: z.number().int(),
    entrypoint: z.string(),
    treeDigest: z.string(),
    fileCount: z.number().int(),
    totalBytes: z.number().int(),
    sessionId: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.string(),
  })
  .openapi("ArtifactVersion");
const ArtifactFileSchema = z
  .object({
    path: z.string(),
    size: z.number().int(),
    sha256: z.string(),
    contentType: z.string(),
  })
  .openapi("ArtifactFile");
const ArtifactResponseSchema = z
  .object({ artifact: ArtifactSchema })
  .openapi("ArtifactResponse");
const ArtifactListResponseSchema = z
  .object({ artifacts: z.array(ArtifactSchema) })
  .openapi("ArtifactListResponse");
const ArtifactDetailResponseSchema = z
  .object({
    artifact: ArtifactSchema,
    latestVersion: ArtifactVersionSchema.extend({
      files: z.array(ArtifactFileSchema),
    }).nullable(),
  })
  .openapi("ArtifactDetailResponse");
const ArtifactVersionListResponseSchema = z
  .object({ versions: z.array(ArtifactVersionSchema) })
  .openapi("ArtifactVersionListResponse");
const ArtifactVersionDetailResponseSchema = z
  .object({
    version: ArtifactVersionSchema,
    files: z.array(ArtifactFileSchema),
  })
  .openapi("ArtifactVersionDetailResponse");
const ArtifactUploadTreeSchema = z.object({
  entrypoint: z.string(),
  treeDigest: z.string(),
  files: z.array(
    z.object({
      path: z.string(),
      size: z.number().int().min(0),
      sha256: z.string(),
    }),
  ),
});
const ArtifactUploadNewBodySchema = ArtifactUploadTreeSchema.extend({
  title: z.string(),
}).openapi("ArtifactUploadNewBody");
const ArtifactUploadUpdateBodySchema = ArtifactUploadTreeSchema.extend({
  artifactId: z.string(),
  baseVersion: z.number().int().min(1),
}).openapi("ArtifactUploadUpdateBody");
const ArtifactUploadCreateBodySchema = z
  .union([ArtifactUploadNewBodySchema, ArtifactUploadUpdateBodySchema])
  .openapi("ArtifactUploadCreateBody");
const ArtifactUploadSessionSchema = z
  .object({
    noop: z.literal(false),
    sessionId: z.string(),
    artifactId: z.string(),
    baseVersion: z.number().int().nullable(),
    status: z.enum(["pending", "published", "expired"]),
    expiresAt: z.string(),
    uploadedPaths: z.array(z.string()),
  })
  .openapi("ArtifactUploadSession");
const ArtifactUploadNoopSchema = z
  .object({
    noop: z.literal(true),
    artifactId: z.string(),
    version: z.number().int(),
  })
  .openapi("ArtifactUploadNoop");
const ArtifactUploadCreateResponseSchema = z
  .union([ArtifactUploadSessionSchema, ArtifactUploadNoopSchema])
  .openapi("ArtifactUploadCreateResponse");
const ArtifactFinalizeResponseSchema = z
  .object({
    noop: z.literal(false),
    artifactId: z.string(),
    version: z.number().int(),
  })
  .openapi("ArtifactFinalizeResponse");
const ArtifactParamsSchema = ProjectIdParamSchema.extend({
  artifactId: z.string().openapi({ param: { name: "artifactId", in: "path" } }),
});
const ArtifactVersionParamsSchema = ArtifactParamsSchema.extend({
  version: z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .openapi({ param: { name: "version", in: "path" }, example: "1" }),
});
const ArtifactVersionFileParamsSchema = ArtifactVersionParamsSchema.extend({
  path: z.string().openapi({
    param: { name: "path", in: "path" },
    description: "File path inside the version; may contain slashes",
    example: "assets/app.js",
  }),
});
const ArtifactUploadSessionParamsSchema = ProjectIdParamSchema.extend({
  sessionId: z.string().openapi({ param: { name: "sessionId", in: "path" } }),
});
const ArtifactUploadFileParamsSchema = ArtifactUploadSessionParamsSchema.extend(
  {
    path: z.string().openapi({
      param: { name: "path", in: "path" },
      description: "File path in the manifest; may contain slashes",
    }),
  },
);
const ArtifactListQuerySchema = z.object({
  archived: z
    .enum(["true", "false"])
    .optional()
    .openapi({ param: { name: "archived", in: "query" } }),
});
const ArtifactUploadHeadersSchema = z.object({
  "Idempotency-Key": z
    .string()
    .min(1)
    .max(255)
    .openapi({
      param: { name: "Idempotency-Key", in: "header" },
    }),
});
const ArtifactTitleBodySchema = z.object({ title: z.string() });

const ProjectSchema = z
  .object({
    id: z.string().openapi({ example: "01KN9P32R248P2PK1413DKQQG5" }),
    name: z.string().openapi({ example: "tatsumaki" }),
    // Optional in the contract: a tm built from it also talks to older servers.
    acceptancePolicy: z.enum(["anyone", "humans_only"]).optional().openapi({
      description:
        "humans_only: only a person can move a story to Accepted, from the web app or with their own tm.",
      example: "anyone",
    }),
  })
  .openapi("Project");

const ProjectGetResponseSchema = z
  .object({
    project: ProjectSchema,
  })
  .openapi("ProjectGetResponse");

const CliVersionCompatibilityResponseSchema = z
  .object({
    apiVersion: z
      .string()
      .openapi({ example: getCliVersionCompatibility().apiVersion }),
    minClientVersion: z
      .string()
      .openapi({ example: getCliVersionCompatibility().minClientVersion }),
  })
  .openapi("CliVersionCompatibilityResponse");

const CliWhoamiResponseSchema = z
  .object({
    id: z.string().openapi({ example: "01KN9P32R248P2PK1413DKQQG5" }),
    email: z.string().email().openapi({ example: "user@example.com" }),
    displayName: z.string().openapi({ example: "Taro" }),
  })
  .openapi("CliWhoamiResponse");

export function buildCliOpenApiDoc() {
  const app = new OpenAPIHono();

  const getStoryByNumberRoute = createRoute({
    operationId: "getStoryByNumber",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}",
    request: {
      params: StoryByNumberParamsSchema,
    },
    responses: {
      200: {
        description: "Story found",
        content: {
          "application/json": {
            schema: StoryGetResponseSchema,
          },
        },
      },
      401: {
        description: "Unauthorized",
      },
      404: {
        description: "Story not found",
      },
    },
  });

  app.openapi(getStoryByNumberRoute, (c) =>
    c.json({ story: storyDetailExample() }),
  );

  const listStoriesRoute = createRoute({
    operationId: "listStories",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/stories",
    request: {
      params: ProjectIdParamSchema,
      query: StoryListQuerySchema,
    },
    responses: {
      200: {
        description: "Stories matching the filter",
        content: {
          "application/json": {
            schema: StoryListResponseSchema,
          },
        },
      },
      400: {
        description: "Invalid query parameters",
      },
      401: {
        description: "Unauthorized",
      },
      403: {
        description: "Forbidden",
      },
    },
  });

  app.openapi(listStoriesRoute, (c) =>
    c.json({
      stories: [
        {
          id: "01KNCFJZJ0Z74X92QPCE0D9MK8",
          storyNumber: 95,
          title: "CLIを用意する",
          status: "Started",
          type: "feature",
        },
      ],
    }),
  );

  const createStoryRoute = createRoute({
    operationId: "createStory",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/stories",
    request: {
      params: ProjectIdParamSchema,
      body: {
        content: {
          "application/json": { schema: StoryCreateBodySchema },
        },
      },
    },
    responses: {
      201: {
        description: "Story created",
        content: { "application/json": { schema: StoryGetResponseSchema } },
      },
      400: { description: "Invalid request body" },
      401: { description: "Unauthorized" },
      403: { description: "Forbidden" },
      409: { description: "Conflict" },
    },
  });
  app.openapi(createStoryRoute, (c) =>
    c.json(
      {
        story: storyDetailExample({
          id: "01",
          storyNumber: 1,
          title: "x",
          status: "Unstarted",
        }),
      },
      201,
    ),
  );

  const reorderStoriesRoute = createRoute({
    operationId: "reorderStories",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/stories/reorder",
    request: {
      params: ProjectIdParamSchema,
      body: {
        content: { "application/json": { schema: StoryReorderBodySchema } },
      },
    },
    responses: {
      200: {
        description: "Stories reordered",
        content: { "application/json": { schema: StoryListResponseSchema } },
      },
      400: { description: "Invalid request body" },
      401: { description: "Unauthorized" },
      403: { description: "Forbidden" },
    },
  });
  app.openapi(reorderStoriesRoute, (c) => c.json({ stories: [] }));

  const updateStoryRoute = createRoute({
    operationId: "updateStory",
    method: "patch",
    path: "/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}",
    request: {
      params: StoryByNumberParamsSchema,
      body: {
        content: { "application/json": { schema: StoryUpdateBodySchema } },
      },
    },
    responses: {
      200: {
        description: "Story updated",
        content: { "application/json": { schema: StoryGetResponseSchema } },
      },
      400: { description: "Invalid request body" },
      401: { description: "Unauthorized" },
      403: { description: "Forbidden" },
      404: { description: "Story not found" },
      409: { description: "Conflict" },
    },
  });
  app.openapi(updateStoryRoute, (c) =>
    c.json({
      story: storyDetailExample({ id: "01", storyNumber: 1, title: "x" }),
    }),
  );

  for (const [operationId, action] of [
    ["archiveStory", "archive"],
    ["unarchiveStory", "unarchive"],
  ] as const) {
    const route = createRoute({
      operationId,
      method: "post",
      path: `/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}/${action}`,
      request: { params: StoryByNumberParamsSchema },
      responses: {
        200: {
          description: "Story archive state changed",
          content: { "application/json": { schema: StoryGetResponseSchema } },
        },
        401: { description: "Unauthorized" },
        403: { description: "Forbidden" },
        404: { description: "Story not found" },
        409: { description: "Invalid state or conflict" },
      },
    });
    app.openapi(route, (c) => c.json({ story: storyDetailExample() }));
  }

  const unassignStoryIterationRoute = createRoute({
    operationId: "unassignStoryIteration",
    method: "delete",
    path: "/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}/iteration",
    request: { params: StoryByNumberParamsSchema },
    responses: {
      200: {
        description:
          "Story removed from its iteration (changed=false when it was not assigned)",
        content: {
          "application/json": { schema: StoryIterationUnassignResponseSchema },
        },
      },
      401: { description: "Unauthorized" },
      403: { description: "Forbidden" },
      404: { description: "Story not found" },
      409: { description: "Story is archived or not Unstarted" },
    },
  });
  app.openapi(unassignStoryIterationRoute, (c) =>
    c.json({ story: storyDetailExample(), changed: true }, 200),
  );

  const listStoryCommentsRoute = createRoute({
    operationId: "listStoryComments",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}/comments",
    request: {
      params: StoryByNumberParamsSchema,
      query: StoryCommentListQuerySchema,
    },
    responses: {
      200: {
        description: "A page of comments",
        content: {
          "application/json": { schema: StoryCommentListResponseSchema },
        },
      },
      400: { description: "Invalid query" },
      401: { description: "Unauthorized" },
      403: { description: "Forbidden" },
      404: { description: "Story not found" },
    },
  });
  app.openapi(listStoryCommentsRoute, (c) =>
    c.json({ comments: [], hasMore: false, nextCursor: null }, 200),
  );

  const createStoryCommentRoute = createRoute({
    operationId: "createStoryComment",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}/comments",
    request: {
      params: StoryByNumberParamsSchema,
      body: {
        content: { "application/json": { schema: StoryCommentBodySchema } },
      },
    },
    responses: {
      201: { description: "Comment created" },
      400: { description: "Invalid request body" },
      401: { description: "Unauthorized" },
      403: { description: "Forbidden" },
      404: { description: "Story not found" },
    },
  });
  app.openapi(createStoryCommentRoute, (c) =>
    c.json({ comment: { id: "c1", body: "x" } }, 201),
  );

  for (const [operationId, method, summary] of [
    ["addStoryBlocker", "post", "Blocker added"],
    ["removeStoryBlocker", "delete", "Blocker removed"],
  ] as const) {
    const blockerRoute = createRoute({
      operationId,
      method,
      path: "/programmatic-api/v1/projects/{projectId}/stories/{storyNumber}/blockers",
      request: {
        params: StoryByNumberParamsSchema,
        body: {
          content: { "application/json": { schema: StoryBlockerBodySchema } },
        },
      },
      responses: {
        200: {
          description: summary,
          content: {
            "application/json": { schema: StoryBlockerResponseSchema },
          },
        },
        400: { description: "Invalid request body or a story blocking itself" },
        401: { description: "Unauthorized" },
        403: { description: "Forbidden" },
        404: { description: "Story not found" },
        409: { description: "The blocker would create a cycle" },
      },
    });
    app.openapi(blockerRoute, (c) =>
      c.json(
        {
          story: storyDetailExample(),
          relatedStory: storyDetailExample(),
          changed: true,
        },
        200,
      ),
    );
  }

  const getProjectRoute = createRoute({
    operationId: "getProject",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}",
    request: {
      params: ProjectIdParamSchema,
    },
    responses: {
      200: {
        description: "Project found",
        content: {
          "application/json": {
            schema: ProjectGetResponseSchema,
          },
        },
      },
      401: {
        description: "Unauthorized",
      },
      403: {
        description: "Forbidden",
      },
      404: {
        description: "Project not found",
      },
    },
  });

  app.openapi(getProjectRoute, (c) =>
    c.json({
      project: {
        id: "01KN9P32R248P2PK1413DKQQG5",
        name: "tatsumaki",
      },
    }),
  );

  const versionRoute = createRoute({
    operationId: "getCliVersionCompatibility",
    method: "get",
    path: "/programmatic-api/v1/version",
    responses: {
      200: {
        description: "CLI compatibility versions",
        content: {
          "application/json": {
            schema: CliVersionCompatibilityResponseSchema,
          },
        },
      },
      401: {
        description: "Unauthorized",
      },
    },
  });

  app.openapi(versionRoute, (c) => c.json(getCliVersionCompatibility()));

  const whoamiRoute = createRoute({
    operationId: "getCliWhoami",
    method: "get",
    path: "/programmatic-api/v1/whoami",
    responses: {
      200: {
        description: "Current CLI user",
        content: {
          "application/json": {
            schema: CliWhoamiResponseSchema,
          },
        },
      },
      401: {
        description: "Unauthorized",
      },
    },
  });

  app.openapi(whoamiRoute, (c) =>
    c.json({
      id: "01KN9P32R248P2PK1413DKQQG5",
      email: "user@example.com",
      displayName: "Taro",
    }),
  );

  const listArtifactsRoute = createRoute({
    operationId: "listArtifacts",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts",
    request: {
      params: ProjectIdParamSchema,
      query: ArtifactListQuerySchema,
    },
    responses: {
      200: {
        description: "Artifacts",
        content: { "application/json": { schema: ArtifactListResponseSchema } },
      },
      401: { description: "Unauthorized" },
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(listArtifactsRoute, (c) => c.json({ artifacts: [] }));

  const getArtifactRoute = createRoute({
    operationId: "getArtifact",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}",
    request: {
      params: ArtifactParamsSchema,
    },
    responses: {
      200: {
        description: "Artifact with its latest version",
        content: {
          "application/json": { schema: ArtifactDetailResponseSchema },
        },
      },
      401: { description: "Unauthorized" },
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(getArtifactRoute, (c) =>
    c.json({
      artifact: {
        id: "01",
        projectId: "p",
        title: "x",
        archivedAt: null,
        latestVersion: 1,
        createdBy: "u",
        createdAt: "t",
        updatedAt: "t",
      },
      latestVersion: null,
    }),
  );

  const updateArtifactRoute = createRoute({
    operationId: "updateArtifact",
    method: "patch",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}",
    request: {
      params: ArtifactParamsSchema,
      body: {
        content: { "application/json": { schema: ArtifactTitleBodySchema } },
      },
    },
    responses: {
      200: {
        description: "Artifact updated; no new version is created",
        content: { "application/json": { schema: ArtifactResponseSchema } },
      },
      401: { description: "Unauthorized" },
      400: artifactErrorResponse(400, "Invalid request"),
      403: artifactErrorResponse(403, "Forbidden"),
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(updateArtifactRoute, (c) =>
    c.json({
      artifact: {
        id: "01",
        projectId: "p",
        title: "x",
        archivedAt: null,
        latestVersion: 1,
        createdBy: "u",
        createdAt: "t",
        updatedAt: "t",
      },
    }),
  );

  const archiveArtifactRoute = createRoute({
    operationId: "archiveArtifact",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}/archive",
    request: {
      params: ArtifactParamsSchema,
    },
    responses: {
      200: {
        description: "Artifact archived",
        content: { "application/json": { schema: ArtifactResponseSchema } },
      },
      401: { description: "Unauthorized" },
      403: artifactErrorResponse(403, "Forbidden"),
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(archiveArtifactRoute, (c) =>
    c.json({
      artifact: {
        id: "01",
        projectId: "p",
        title: "x",
        archivedAt: null,
        latestVersion: 1,
        createdBy: "u",
        createdAt: "t",
        updatedAt: "t",
      },
    }),
  );

  const unarchiveArtifactRoute = createRoute({
    operationId: "unarchiveArtifact",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}/unarchive",
    request: {
      params: ArtifactParamsSchema,
    },
    responses: {
      200: {
        description: "Artifact unarchived",
        content: { "application/json": { schema: ArtifactResponseSchema } },
      },
      401: { description: "Unauthorized" },
      403: artifactErrorResponse(403, "Forbidden"),
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(unarchiveArtifactRoute, (c) =>
    c.json({
      artifact: {
        id: "01",
        projectId: "p",
        title: "x",
        archivedAt: null,
        latestVersion: 1,
        createdBy: "u",
        createdAt: "t",
        updatedAt: "t",
      },
    }),
  );

  const listArtifactVersionsRoute = createRoute({
    operationId: "listArtifactVersions",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}/versions",
    request: {
      params: ArtifactParamsSchema,
    },
    responses: {
      200: {
        description: "Versions, newest first",
        content: {
          "application/json": { schema: ArtifactVersionListResponseSchema },
        },
      },
      401: { description: "Unauthorized" },
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(listArtifactVersionsRoute, (c) => c.json({ versions: [] }));

  const getArtifactVersionRoute = createRoute({
    operationId: "getArtifactVersion",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}/versions/{version}",
    request: {
      params: ArtifactVersionParamsSchema,
    },
    responses: {
      200: {
        description: "Version with its file manifest",
        content: {
          "application/json": { schema: ArtifactVersionDetailResponseSchema },
        },
      },
      401: { description: "Unauthorized" },
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(getArtifactVersionRoute, (c) =>
    c.json({
      version: {
        artifactId: "01",
        version: 1,
        entrypoint: "index.html",
        treeDigest: "d",
        fileCount: 1,
        totalBytes: 1,
        sessionId: null,
        createdBy: "u",
        createdAt: "t",
      },
      files: [],
    }),
  );

  const downloadArtifactFileRoute = createRoute({
    operationId: "downloadArtifactFile",
    method: "get",
    path: "/programmatic-api/v1/projects/{projectId}/artifacts/{artifactId}/versions/{version}/files/{path}",
    request: { params: ArtifactVersionFileParamsSchema },
    responses: {
      200: {
        description:
          "File bytes with the server-decided Content-Type, nosniff and a sandbox CSP",
        content: {
          "application/octet-stream": {
            schema: z.string().openapi({ format: "binary" }),
          },
        },
      },
      401: { description: "Unauthorized" },
      404: artifactErrorResponse(404, "Not found"),
    },
  });
  app.openapi(downloadArtifactFileRoute, (c) => c.body("", 200));

  const createArtifactUploadRoute = createRoute({
    operationId: "createArtifactUpload",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/artifact-uploads",
    request: {
      params: ProjectIdParamSchema,
      headers: ArtifactUploadHeadersSchema,
      body: {
        content: {
          "application/json": { schema: ArtifactUploadCreateBodySchema },
        },
      },
    },
    responses: {
      201: {
        description:
          "Upload session created, or replayed for the same Idempotency-Key",
        content: {
          "application/json": { schema: ArtifactUploadCreateResponseSchema },
        },
      },
      200: {
        description:
          "The tree equals the latest version (noop: true); nothing was created",
        content: {
          "application/json": { schema: ArtifactUploadCreateResponseSchema },
        },
      },
      401: { description: "Unauthorized" },
      400: artifactErrorResponse(400, "Invalid request"),
      403: artifactErrorResponse(403, "Forbidden"),
      404: artifactErrorResponse(404, "Not found"),
      409: artifactErrorResponse(409, "Conflict"),
      413: artifactErrorResponse(413, "Payload too large"),
      415: artifactErrorResponse(415, "Unsupported media type"),
      422: artifactErrorResponse(422, "Unprocessable"),
    },
  });
  app.openapi(createArtifactUploadRoute, (c) =>
    c.json(
      {
        noop: false as const,
        sessionId: "s",
        artifactId: "a",
        baseVersion: null,
        status: "pending" as const,
        expiresAt: "t",
        uploadedPaths: [],
      },
      201,
    ),
  );

  const uploadArtifactFileRoute = createRoute({
    operationId: "uploadArtifactFile",
    method: "put",
    path: "/programmatic-api/v1/projects/{projectId}/artifact-uploads/{sessionId}/files/{path}",
    request: {
      params: ArtifactUploadFileParamsSchema,
      body: {
        required: true,
        content: {
          "application/octet-stream": {
            schema: z.string().openapi({ format: "binary" }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "File stored",
        content: {
          "application/json": {
            schema: z.object({
              path: z.string(),
              uploadedCount: z.number().int(),
            }),
          },
        },
      },
      401: { description: "Unauthorized" },
      403: artifactErrorResponse(403, "Forbidden"),
      404: artifactErrorResponse(404, "Not found"),
      410: artifactErrorResponse(410, "Upload session expired"),
      413: artifactErrorResponse(413, "Payload too large"),
      422: artifactErrorResponse(422, "Unprocessable"),
    },
  });
  app.openapi(uploadArtifactFileRoute, (c) =>
    c.json({ path: "x", uploadedCount: 1 }),
  );

  const finalizeArtifactUploadRoute = createRoute({
    operationId: "finalizeArtifactUpload",
    method: "post",
    path: "/programmatic-api/v1/projects/{projectId}/artifact-uploads/{sessionId}/finalize",
    request: {
      params: ArtifactUploadSessionParamsSchema,
    },
    responses: {
      200: {
        description:
          "Version published; repeating the call returns the same result",
        content: {
          "application/json": { schema: ArtifactFinalizeResponseSchema },
        },
      },
      401: { description: "Unauthorized" },
      403: artifactErrorResponse(403, "Forbidden"),
      404: artifactErrorResponse(404, "Not found"),
      409: artifactErrorResponse(409, "Conflict"),
      410: artifactErrorResponse(410, "Upload session expired"),
    },
  });
  app.openapi(finalizeArtifactUploadRoute, (c) =>
    c.json({ noop: false as const, artifactId: "a", version: 1 }),
  );

  registerDecisionOpenApi(app);
  registerEpicOpenApi(app);
  registerStoryMapOpenApi(app);

  app.openAPIRegistry.register("ArtifactError", ArtifactErrorSchema);

  return app.getOpenAPI31Document({
    openapi: "3.1.0",
    info: {
      title: "tatsumaki CLI API",
      version: "0.0.20",
    },
  });
}
