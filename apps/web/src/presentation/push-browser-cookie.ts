import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env } from "../index";

// Names this browser's subscription, so that logging out can delete it without
// the page's help. Sent to /logout only.
const NAME = "push_browser";
const OPTIONS = {
  path: "/logout",
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
} as const;

export function rememberPushBrowser(c: Context<Env>, id: string) {
  setCookie(c, NAME, id, { ...OPTIONS, maxAge: 400 * 24 * 60 * 60 });
}

export const readPushBrowser = (c: Context<Env>) => getCookie(c, NAME);

export function forgetPushBrowser(c: Context<Env>) {
  deleteCookie(c, NAME, OPTIONS);
}
