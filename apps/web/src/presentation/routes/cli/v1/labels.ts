import { Hono } from "hono";
import {
  createProjectLabel,
  listProjectLabels,
} from "../../../../application/usecases/manage-project-labels";
import { D1ProjectLabelRepository } from "../../../../infrastructure/db/repositories/d1-project-label-repository";
import type { Env } from "../../../../index";
import { requireProjectMembership } from "../../project-membership";
import { toCreateLabelErrorResponse } from "../../labels/error-responses";

export const cliV1LabelsRoute = new Hono<Env>();

cliV1LabelsRoute.get("/:projectId/labels", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }

  const result = await listProjectLabels(
    new D1ProjectLabelRepository(c.env.DB),
    projectId,
  );
  if (result.isErr()) {
    return c.json({ error: "Failed to load labels" }, 500);
  }

  return c.json({
    labels: result.value.map(({ id, name, color }) => ({ id, name, color })),
  });
});

cliV1LabelsRoute.post("/:projectId/labels", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }
  if (membership.member.role === "viewer") {
    return c.json({ error: "Viewers cannot change labels" }, 403);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const { name, color } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || typeof color !== "string") {
    return c.json({ error: "name and color are required" }, 400);
  }

  const result = await createProjectLabel(
    new D1ProjectLabelRepository(c.env.DB),
    { projectId, name, color },
  );
  if (result.isErr()) {
    const response = toCreateLabelErrorResponse(result.error);
    return c.json({ error: response.message }, response.status);
  }

  const { id, name: createdName, color: createdColor } = result.value;
  return c.json({ label: { id, name: createdName, color: createdColor } }, 201);
});
