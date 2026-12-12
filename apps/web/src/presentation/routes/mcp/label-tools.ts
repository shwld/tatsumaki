import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  createProjectLabel,
  listProjectLabels,
} from "../../../application/usecases/manage-project-labels";
import { D1ProjectLabelRepository } from "../../../infrastructure/db/repositories/d1-project-label-repository";
import { D1ProjectRepository } from "../../../infrastructure/db/repositories/d1-project-repository";
import type { ProjectWriteGuardBindings } from "../../../infrastructure/entitlements/project-write-guard";
import type { CurrentUser } from "../../middleware/access-auth";
import { toCreateLabelErrorResponse } from "../labels/error-responses";
import { requireProjectAccess } from "./project-access";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./tool-annotations";
import { toolFailure, toolJson } from "./tool-result";

const projectIdField = z.string().min(1).describe("The project ID");

export function registerLabelTools(
  server: McpServer,
  {
    db,
    env,
    currentUser,
  }: {
    db: D1Database;
    env: ProjectWriteGuardBindings;
    currentUser: CurrentUser;
  },
) {
  const projectRepository = new D1ProjectRepository(db);
  const labelRepository = new D1ProjectLabelRepository(db);

  server.registerTool(
    "list_labels",
    {
      title: "List Labels",
      annotations: readOnlyToolAnnotations,
      description:
        "List the labels of a project with their IDs, names and colors.",
      inputSchema: z.object({ projectId: projectIdField }),
    },
    async ({ projectId }) => {
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
      );
      if (!access.ok) return access.response;
      const result = await listProjectLabels(labelRepository, projectId);
      if (result.isErr()) return toolFailure("Failed to load labels");
      return toolJson({
        labels: result.value.map(({ id, name, color }) => ({
          id,
          name,
          color,
        })),
      });
    },
  );

  server.registerTool(
    "create_label",
    {
      title: "Create Label",
      annotations: writeToolAnnotations,
      description: "Create a label in a project. Viewers cannot create labels.",
      inputSchema: z.object({
        projectId: projectIdField,
        name: z.string().describe("The label name (1-50 characters)"),
        color: z.string().describe('A hex color such as "#ff0000"'),
      }),
    },
    async ({ projectId, name, color }) => {
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
      );
      if (!access.ok) return access.response;
      if (access.member.role === "viewer") {
        return toolFailure("Viewers cannot change labels");
      }
      const result = await createProjectLabel(labelRepository, {
        projectId,
        name,
        color,
      });
      if (result.isErr()) {
        return toolFailure(toCreateLabelErrorResponse(result.error).message);
      }
      const { id, name: createdName, color: createdColor } = result.value;
      return toolJson({
        label: { id, name: createdName, color: createdColor },
      });
    },
  );
}
