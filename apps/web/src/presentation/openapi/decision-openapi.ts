import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
  DECISION_LIMITS,
  DECISION_STATUSES,
} from "../../domain/entities/story-decision";

const ProjectParamsSchema = z.object({
  projectId: z
    .string()
    .min(1)
    .openapi({
      param: { name: "projectId", in: "path" },
      example: "project-123",
    }),
});

const StoryParamsSchema = ProjectParamsSchema.extend({
  storyNumber: z
    .string()
    .min(1)
    .openapi({ param: { name: "storyNumber", in: "path" }, example: "95" }),
});

const DecisionParamsSchema = ProjectParamsSchema.extend({
  number: z
    .string()
    .min(1)
    .openapi({ param: { name: "number", in: "path" }, example: "1" }),
});

const DecisionListQuerySchema = z.object({
  status: z
    .enum(DECISION_STATUSES)
    .optional()
    .openapi({ param: { name: "status", in: "query" } }),
  after: z
    .string()
    .optional()
    .openapi({
      param: { name: "after", in: "query" },
      description: "Show the decisions after this number",
    }),
  limit: z
    .string()
    .optional()
    .openapi({
      param: { name: "limit", in: "query" },
      description: "Default 50, at most 100",
    }),
});

const idSchema = z.string().openapi({ example: "color" });

const ComponentSchema = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("choice"),
      id: idSchema,
      label: z.string(),
      multiple: z.boolean().optional(),
      required: z.boolean().optional(),
      allowOther: z.boolean().optional(),
      options: z
        .array(
          z.object({
            id: idSchema,
            label: z.string(),
            description: z.string().nullable().optional(),
            recommended: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(DECISION_LIMITS.options),
    }),
    z.object({
      type: z.literal("text"),
      id: idSchema,
      label: z.string(),
      required: z.boolean().optional(),
      multiline: z.boolean().optional(),
      maxLength: z.number().int().optional(),
    }),
  ])
  .openapi("DecisionComponent");

const RequestBodySchema = z.object({
  question: z.string().min(1).max(DECISION_LIMITS.question),
  context: z
    .string()
    .max(DECISION_LIMITS.context)
    .optional()
    .openapi({ description: "Markdown" }),
  components: z.array(ComponentSchema).min(1).max(DECISION_LIMITS.components),
});

const DecisionSchema = z
  .object({
    number: z.number().int(),
    storyId: z.string(),
    storyNumber: z.number().int(),
    status: z.enum(DECISION_STATUSES),
    question: z.string(),
    context: z.string(),
    components: z.array(ComponentSchema),
    answer: z
      .object({
        values: z.record(
          z.string(),
          z.union([
            z.string(),
            z.object({
              selected: z.array(z.string()),
              other: z.string().nullable(),
            }),
          ]),
        ),
        answeredBy: z.object({
          userId: z.string().nullable(),
          name: z.string().nullable(),
        }),
        answeredAt: z.string(),
        revision: z.number().int(),
      })
      .nullable(),
    agentName: z.string().nullable(),
    acknowledgedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("Decision");

const DecisionResponseSchema = z.object({ decision: DecisionSchema });

const json = <T extends z.ZodType>(description: string, schema: T) => ({
  description,
  content: { "application/json": { schema } },
});

const PROJECT = "/programmatic-api/v1/projects/{projectId}";

export function registerDecisionOpenApi(app: OpenAPIHono) {
  const denied = {
    401: { description: "Unauthorized" },
    403: { description: "Forbidden" },
  };

  app.openAPIRegistry.registerPath(
    createRoute({
      operationId: "requestDecision",
      method: "post",
      path: `${PROJECT}/stories/{storyNumber}/decisions`,
      request: {
        params: StoryParamsSchema,
        body: {
          content: { "application/json": { schema: RequestBodySchema } },
        },
      },
      responses: {
        201: json("Decision requested", DecisionResponseSchema),
        400: { description: "Invalid form" },
        ...denied,
        404: { description: "Story not found" },
        409: { description: "Story is archived" },
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      operationId: "listDecisions",
      method: "get",
      path: `${PROJECT}/decisions`,
      request: {
        params: ProjectParamsSchema,
        query: DecisionListQuerySchema,
      },
      responses: {
        200: json(
          "A page of decisions, oldest first",
          z.object({
            decisions: z.array(DecisionSchema),
            hasMore: z.boolean(),
          }),
        ),
        400: { description: "Invalid query" },
        ...denied,
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      operationId: "getDecision",
      method: "get",
      path: `${PROJECT}/decisions/{number}`,
      request: { params: DecisionParamsSchema },
      responses: {
        200: json("Decision found", DecisionResponseSchema),
        ...denied,
        404: { description: "Decision not found" },
      },
    }),
  );
  for (const [operationId, action, description] of [
    ["acknowledgeDecision", "ack", "Answer received"],
    ["cancelDecision", "cancel", "Decision withdrawn"],
  ] as const) {
    app.openAPIRegistry.registerPath(
      createRoute({
        operationId,
        method: "post",
        path: `${PROJECT}/decisions/{number}/${action}`,
        request: {
          params: DecisionParamsSchema,
          ...(action === "ack"
            ? {
                body: {
                  required: false,
                  content: {
                    "application/json": {
                      schema: z.object({
                        revision: z.number().int().optional(),
                      }),
                    },
                  },
                },
              }
            : {}),
        },
        responses: {
          200: json(description, DecisionResponseSchema),
          ...denied,
          404: { description: "Decision not found" },
          409: { description: "The status does not allow this change" },
        },
      }),
    );
  }
}
