import type { Context } from "hono";
import { ok } from "neverthrow";
import type { Env } from "../../index";
import type { ProjectMember } from "../../domain/entities/project-member";
import { D1ProjectRepository } from "../../infrastructure/db/repositories/d1-project-repository";

declare module "hono" {
  interface ContextVariableMap {
    /** A membership already read during this request (project write gate). */
    checkedMember?: ProjectMember;
  }
}

export async function requireProjectMembership(
  c: Context<Env>,
  projectId: string,
): Promise<
  | { ok: true; member: ProjectMember; repository: D1ProjectRepository }
  | { ok: false; response: Response }
> {
  const repository = new D1ProjectRepository(c.env.DB);
  const currentUser = c.get("currentUser");

  // The write gate may have just read it for this same request.
  const checked = c.get("checkedMember");
  const memberResult =
    checked?.projectId === projectId && checked.userId === currentUser.id
      ? ok(checked)
      : await repository.findMember(projectId, currentUser.id);
  if (memberResult.isErr()) {
    return {
      ok: false,
      response: c.json({ error: "Failed to load project membership" }, 500),
    };
  }

  if (!memberResult.value) {
    return {
      ok: false,
      response: c.json(
        {
          error:
            "You do not have access to this project. Ask a project owner to invite you.",
        },
        403,
      ),
    };
  }

  return { ok: true, member: memberResult.value, repository };
}

/**
 * For routes that change data: viewers are read-only. Membership is checked
 * first, so a non-member gets the same answer as on a read.
 */
export async function requireProjectEditor(
  c: Context<Env>,
  projectId: string,
  viewerMessage = "Viewers cannot change stories",
) {
  const membership = await requireProjectMembership(c, projectId);
  if (membership.ok && membership.member.role === "viewer") {
    return {
      ok: false as const,
      response: c.json({ error: viewerMessage }, 403),
    };
  }
  return membership;
}
