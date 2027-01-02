import type { Context, MiddlewareHandler } from "hono";
import type {
  ActorChannel,
  ActorOrigin,
} from "../../domain/entities/story-timeline";
import type { Env } from "../../index";

declare module "hono" {
  interface ContextVariableMap {
    actorChannel?: ActorChannel;
  }
}

/** The server decides the channel from the route, so a client cannot set it. */
export function captureActorChannel(
  channel: ActorChannel,
): MiddlewareHandler<Env> {
  return async (c, next) => {
    c.set("actorChannel", channel);
    await next();
  };
}

export function actorOriginOf(c: Context<Env>): ActorOrigin {
  return {
    channel: c.get("actorChannel") ?? null,
    agentName: c.get("agentName") ?? null,
    apiKeyName: c.get("apiKeyName") ?? null,
  };
}

/**
 * Whether a person did this operation (ADR-0022): the web app, or `tm` signed in
 * as the user that names no agent. API keys, MCP and anything else count as an
 * agent's.
 */
export function actsAsPerson(c: Context<Env>): boolean {
  if (c.get("actorChannel") === "web") return true;
  return (
    c.get("actorChannel") === "cli" &&
    c.get("apiKeyId") === undefined &&
    c.get("tmWithoutAgent") === true
  );
}
