import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getOrCreateCurrentUser } from "../../../application/usecases/get-or-create-current-user";
import { D1UserRepository } from "../../../infrastructure/db/repositories/d1-user-repository";
import type { CurrentUser } from "../../middleware/access-auth";
import { toCurrentUserResponse } from "../current-user-response";
import { readOnlyToolAnnotations } from "./tool-annotations";
import { toolFailure, toolJson } from "./tool-result";

export function registerCurrentUserTool(
  server: McpServer,
  { db, currentUser }: { db: D1Database; currentUser: CurrentUser },
) {
  server.registerTool(
    "get_current_user",
    {
      title: "Get Current User",
      annotations: readOnlyToolAnnotations,
      description:
        "Get the ID, email and display name of the authorized user. Use the ID to assign yourself in update_story ownerIds.",
      inputSchema: z.object({}),
    },
    async () => {
      const result = await getOrCreateCurrentUser(new D1UserRepository(db), {
        id: currentUser.id,
        accessEmail: currentUser.email,
      });
      if (result.isErr()) return toolFailure("Failed to resolve current user");
      return toolJson(toCurrentUserResponse(result.value));
    },
  );
}
