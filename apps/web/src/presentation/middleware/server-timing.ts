import type { MiddlewareHandler } from "hono";
import {
  collectTiming,
  timedD1,
} from "../../infrastructure/logging/request-timing";
import type { Bindings, Env } from "../../index";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// The sign-in instance is cached per bindings object, so each keeps one copy.
const timedBindings = new WeakMap<Bindings, Bindings>();

/** The same bindings, read as they are now, with a timed `DB`. */
function withTimedDb(bindings: Bindings): Bindings {
  let timed = timedBindings.get(bindings);
  if (!timed) {
    const db = timedD1(bindings.DB);
    timed = new Proxy(bindings, {
      get: (target, property) =>
        property === "DB" ? db : Reflect.get(target, property),
    });
    timedBindings.set(bindings, timed);
  }
  return timed;
}

/**
 * Adds `Server-Timing` to the answers of writes, so that a slow save can be
 * broken down from the browser. Goes before the sign-in check to include it.
 */
export const serverTiming = (): MiddlewareHandler<Env> => {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    c.env = withTimedDb(c.env);
    const value = await collectTiming(c.req.raw.cf?.colo, next);
    // Not `c.res.headers`: a Durable Object answers with immutable ones.
    c.header("Server-Timing", value, { append: true });
  };
};
