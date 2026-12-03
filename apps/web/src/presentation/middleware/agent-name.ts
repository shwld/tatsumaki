import type { MiddlewareHandler } from "hono";
import type { Env } from "../../index";

// The format `tm` sends; the name limit matches the CLI's.
const CLI_AGENT_USER_AGENT =
  /^tm\/[0-9A-Za-z.+-]+ Agent\/([0-9A-Za-z_-]{1,64})$/;

declare module "hono" {
  interface ContextVariableMap {
    agentName?: string;
  }
}

/**
 * Records which AI agent drove the CLI. Any client can send this header, so it
 * is display metadata only and must not take part in authorization.
 */
export function captureAgentName(): MiddlewareHandler<Env> {
  return async (c, next) => {
    const match = c.req.header("user-agent")?.match(CLI_AGENT_USER_AGENT);
    if (match) c.set("agentName", match[1]);
    await next();
  };
}
