import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env } from "../index";

// Names this browser's subscription and its owner, so that the server can drop
// it on logout, or when someone else turns out to be signed in here, without
// the page's help.
const NAME = "push_browser";
const OPTIONS = {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
} as const;

export function rememberPushBrowser(
  c: Context<Env>,
  key: string,
  userId: string,
) {
  setCookie(c, NAME, `${key}.${userId}`, {
    ...OPTIONS,
    maxAge: 400 * 24 * 60 * 60,
  });
}

export function readPushBrowser(c: Context<Env>) {
  const value = getCookie(c, NAME);
  const dot = value?.indexOf(".") ?? -1;
  if (!value || dot < 1) return null;
  return { key: value.slice(0, dot), userId: value.slice(dot + 1) };
}

export function forgetPushBrowser(c: Context<Env>) {
  deleteCookie(c, NAME, OPTIONS);
}
