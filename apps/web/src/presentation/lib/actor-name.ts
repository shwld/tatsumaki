import type { Context } from "hono";
import type { Env } from "../../index";

/** The name recorded on activity entries for the current request. */
export function resolveActorName(c: Context<Env>): string {
  const apiKeyName = c.get("apiKeyName");
  if (apiKeyName !== undefined) return `API Key: ${apiKeyName}`;
  const user = c.get("currentUser");
  return user.email ?? user.id;
}
