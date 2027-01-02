import { ANALYTICS_CSP_SOURCES, ANALYTICS_REFERRER_POLICY } from "./analytics";

/**
 * The app has no inline script, so scripts are limited to the build assets.
 * `'self'` is avoided because it would also cover /artifact-content/, letting
 * an uploaded artifact run as a script inside the authenticated app
 * (ADR-0010 §2).
 *
 * The only frames the app embeds are artifact previews, so frames (and any
 * later navigation of them, e.g. an artifact sending its own iframe elsewhere)
 * are limited to /artifact-content/ too.
 *
 * The one service worker (Web Push) is a single file outside /assets/, so
 * workers get their own list instead of widening `script-src`.
 *
 * Besides the opt-in analytics, Turnstile (onboarding) is the only third-party
 * script and frame:
 * https://developers.cloudflare.com/turnstile/reference/content-security-policy/
 */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * `contentOrigin` is where artifact previews are served from: the app origin
 * itself unless a separate site is configured (ADR-0012 §3).
 */
export function spaIndexHeaders(
  origin: string,
  contentOrigin: string = origin,
  { analytics = false }: { analytics?: boolean } = {},
): Record<string, string> {
  const scriptSources = [`${origin}/assets/`, TURNSTILE_ORIGIN];
  if (analytics) scriptSources.push(ANALYTICS_CSP_SOURCES.script);
  return {
    "Content-Security-Policy": `script-src ${scriptSources.join(" ")}; worker-src ${origin}/push-sw.js; frame-src ${contentOrigin}/artifact-content/ ${TURNSTILE_ORIGIN}; object-src 'none'; base-uri 'self'`,
    ...(analytics ? { "Referrer-Policy": ANALYTICS_REFERRER_POLICY } : {}),
  };
}
