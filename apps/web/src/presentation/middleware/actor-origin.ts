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
