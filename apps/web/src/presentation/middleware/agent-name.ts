import type { MiddlewareHandler } from "hono";
import type { Env } from "../../index";

// The format `tm` sends; the name limit matches the CLI's.
const CLI_AGENT_USER_AGENT =
  /^tm\/[0-9A-Za-z.+-]+ Agent\/([0-9A-Za-z_-]{1,64})$/;
// What `tm` sends when it detects no agent.
const CLI_PERSON_USER_AGENT = /^tm\/[0-9A-Za-z.+-]+$/;

declare module "hono" {
  interface ContextVariableMap {
    agentName?: string;
    tmWithoutAgent?: boolean;
  }
}

/**
 * Records which AI agent drove the CLI, or that `tm` named none. Any client can
 * send this header. It is used for display and to tell whether a person did the
 * operation (`actsAsPerson`, ADR-0022), which is a convenience and not a
 * security boundary. It must not take part in any other authorization.
 */
export function captureAgentName(): MiddlewareHandler<Env> {
  return async (c, next) => {
    const userAgent = c.req.header("user-agent") ?? "";
    const match = userAgent.match(CLI_AGENT_USER_AGENT);
    if (match) c.set("agentName", match[1]);
    else if (CLI_PERSON_USER_AGENT.test(userAgent)) {
      c.set("tmWithoutAgent", true);
    }
    await next();
  };
}
