import type { MiddlewareHandler } from "hono";
import type { Env } from "../../index";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Browsers send Origin on every cross-origin write, including form posts, so a
// request with neither header is from a non-browser client such as the CLI.
function isFromAnotherOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin !== null) return origin !== new URL(request.url).origin;
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}

/** CSRF defense for routes that accept the Access session cookie (ADR-0021). */
export const rejectCrossOriginWrites = (): MiddlewareHandler<Env> => {
  return async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method) && isFromAnotherOrigin(c.req.raw)) {
      return c.json({ error: "Forbidden origin" }, 403);
    }
    await next();
  };
};
