import type { MiddlewareHandler } from "hono";
import { authenticateProjectApiKey } from "../application/usecases/authenticate-project-api-key";
import type { ApiKeyScope } from "../domain/entities/project-api-key";
import { D1ProjectApiKeyRepository } from "../infrastructure/db/repositories/d1-project-api-key-repository";
import { D1ProjectRepository } from "../infrastructure/db/repositories/d1-project-repository";
import type { Env } from "../index";

/** What the request knows about the API key it was authenticated with. */
export type ApiKeyProps = {
  id: string;
  name: string;
  projectId: string;
  scopes: ApiKeyScope[];
};

/**
 * `resolveExternalToken` for the OAuth provider: lets `tm` use a project API
 * key with the `cli` scope on the programmatic API (not on MCP).
 */
export async function resolveProgrammaticApiKey(
  db: D1Database,
  request: Request,
  bearer: string,
  basePath: string,
): Promise<{ id: string; apiKey: ApiKeyProps } | null> {
  const { pathname } = new URL(request.url);
  if (pathname !== basePath && !pathname.startsWith(`${basePath}/`)) {
    return null;
  }
  const apiKey = await authenticateProjectApiKey(
    new D1ProjectApiKeyRepository(db),
    bearer,
  );
  if (!apiKey || !apiKey.scopes.includes("cli")) return null;
  return {
    id: apiKey.ownerUserId,
    apiKey: {
      id: apiKey.id,
      name: apiKey.name,
      projectId: apiKey.projectId,
      scopes: apiKey.scopes,
    },
  };
}

const READ_METHODS = new Set(["GET", "HEAD"]);
const KEYLESS_SCOPE_PATHS = new Set(["/v1/version", "/v1/whoami"]);
// The scope family of each resource below a project ("" is the project itself).
// Upload sessions publish artifact versions, so they are artifact access.
const RESOURCE_SCOPES = new Map<string, "story" | "artifact">([
  ["", "story"],
  ["stories", "story"],
  ["decisions", "story"],
  ["labels", "story"],
  ["epics", "story"],
  ["story-maps", "story"],
  ["artifacts", "artifact"],
  ["artifact-uploads", "artifact"],
]);
// [, projectId, first segment below the project]
const PROJECT_PATH = /^\/v1\/projects\/([^/]+)(?:\/([^/]*))?/;

/**
 * Limits a key to its own project and scopes. Anything not listed here is
 * denied, so a new route is closed to API keys until it matches one of these.
 * Requests authenticated otherwise pass through.
 */
export function restrictApiKeyAccess(
  apiKey: ApiKeyProps | undefined,
): MiddlewareHandler<Env> {
  return async (c, next) => {
    if (!apiKey) return next();

    const forbidden = (error: string) => c.json({ error }, 403);
    const isRead = READ_METHODS.has(c.req.method);

    const member = await new D1ProjectRepository(c.env.DB).findMember(
      apiKey.projectId,
      c.get("currentUser").id,
    );
    if (member.isErr()) {
      return c.json({ error: "Failed to load project membership" }, 500);
    }
    if (!member.value) {
      return forbidden("API key owner no longer has access to the project");
    }

    c.set("apiKeyId", apiKey.id);
    c.set("apiKeyName", apiKey.name);
    c.set("apiKeyProjectId", apiKey.projectId);
    c.set("apiKeyScopes", apiKey.scopes);

    if (isRead && KEYLESS_SCOPE_PATHS.has(c.req.path)) return next();

    const match = PROJECT_PATH.exec(c.req.path);
    if (!match) return forbidden("Forbidden");
    const [, projectId, resource = ""] = match;
    const family = RESOURCE_SCOPES.get(resource);
    if (!family) return forbidden("Forbidden");
    if (projectId !== apiKey.projectId) {
      // Artifacts never reveal whether another project exists (ADR-0010).
      return family === "artifact"
        ? c.json({ error: "Not found", code: "NOT_FOUND" }, 404)
        : forbidden("Forbidden");
    }

    const scope: ApiKeyScope = `${family}:${isRead ? "read" : "write"}`;
    if (!apiKey.scopes.includes(scope)) {
      return forbidden("Forbidden: insufficient scope");
    }
    // Same rule as /api-key/v1: a demoted issuer loses write access.
    if (!isRead && member.value.role === "viewer") {
      return forbidden("API key owner no longer has edit permission");
    }
    return next();
  };
}
