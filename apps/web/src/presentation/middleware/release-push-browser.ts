import type { MiddlewareHandler } from "hono";
import { D1PushSubscriptionRepository } from "../../infrastructure/db/repositories/d1-push-subscription-repository";
import type { Env } from "../../index";
import { forgetPushBrowser, readPushBrowser } from "../push-browser-cookie";

/**
 * A session can end without a logout. When someone else then signs in on the
 * same browser, the earlier person's notifications must stop reaching it.
 * Costs no query unless the owner differs.
 */
export const releaseOthersPushBrowser = (): MiddlewareHandler<Env> => {
  return async (c, next) => {
    const browser = readPushBrowser(c);
    if (browser && browser.userId !== c.get("currentUser").id) {
      const deleted = await new D1PushSubscriptionRepository(
        c.env.DB,
      ).deleteBrowser(browser.userId, browser.key);
      // The cookie stays on failure, so that the next request tries again.
      if (deleted.isErr()) {
        console.error("Failed to delete a push subscription");
      } else {
        forgetPushBrowser(c);
      }
    }
    await next();
  };
};
