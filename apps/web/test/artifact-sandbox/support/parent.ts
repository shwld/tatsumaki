import type { Page } from "@playwright/test";
import { spaIndexHeaders } from "../../../src/presentation/spa-headers";
import { canaryAnswer, CANARY_PATH } from "./canary";
import { canaryLines, recordedRequests } from "./recorded";
import { BASE_URL, CONTENT_BASE_URL } from "./server";

/**
 * The page that embeds the artifact, served from the Worker's own origin with
 * the production CSP of the SPA. Its script lives under /assets/ because the
 * real app has no inline script either.
 */
const PARENT_SCRIPT = `
const params = new URLSearchParams(location.search);
const iframe = document.createElement("iframe");
iframe.title = "artifact preview";
iframe.setAttribute("referrerpolicy", "no-referrer");
const sandbox = params.get("sandbox");
if (sandbox !== null) iframe.setAttribute("sandbox", sandbox);
iframe.src = params.get("src");
iframe.id = "artifact-frame";
document.getElementById("slot").append(iframe);

window.__violations = [];
document.addEventListener("securitypolicyviolation", (event) => {
  window.__violations.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
});

const jitter = { max: 0, samples: 0 };
window.__messages = [];
window.__messageSamples = [];
window.addEventListener("message", (event) => {
  window.__messages.push(event.data);
  window.__messageSamples.push(jitter.samples);
});

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  jitter.max = Math.max(jitter.max, now - last - 10);
  jitter.samples += 1;
  last = now;
}, 10);
window.__jitter = jitter;
window.__resetJitter = () => { jitter.max = 0; jitter.samples = 0; last = performance.now(); };
`;

const PARENT_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>parent</title></head>
<body><main id="slot"></main><script src="/assets/parent.js"></script></body></html>`;

export const PARENT_PATH = "/__parent";
export const CONTROL_PARENT_PATH = "/__parent-control";

export function parentUrl(options: {
  src: string;
  /** Absent: the iframe has no sandbox attribute at all. */
  sandbox?: string;
  control?: boolean;
}): string {
  const query = new URLSearchParams({ src: options.src });
  if (options.sandbox !== undefined) query.set("sandbox", options.sandbox);
  return `${BASE_URL}${options.control ? CONTROL_PARENT_PATH : PARENT_PATH}?${query}`;
}

/** Installs the parent pages and the canary endpoints on a Playwright page. */
export async function installParentRoutes(page: Page): Promise<{
  canaryHits: () => Promise<string[]>;
}> {
  const hits: string[] = [];
  const seenBefore = canaryLines(await recordedRequests()).length;

  await page.route(`${BASE_URL}${PARENT_PATH}**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      headers: spaIndexHeaders(BASE_URL, CONTENT_BASE_URL),
      body: PARENT_HTML,
    }),
  );
  await page.route(`${BASE_URL}${CONTROL_PARENT_PATH}**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: PARENT_HTML,
    }),
  );
  await page.route(`${BASE_URL}/assets/parent.js`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript; charset=utf-8",
      body: PARENT_SCRIPT,
    }),
  );
  // Anything an artifact manages to reach lands here, or on the proxy for what
  // bypasses Playwright's routes, and is counted.
  // On the context: a service worker script is fetched outside the page's own
  // routes, and without this the control would be refused for the wrong reason.
  await page.context().route(/__canary/, (route) => {
    const url = new URL(route.request().url());
    hits.push(`${route.request().method()} ${route.request().url()}`);
    const answer = canaryAnswer(url.pathname);
    return route.fulfill({
      status: 200,
      contentType: answer.contentType,
      headers: { "Access-Control-Allow-Origin": "*" },
      body: answer.body,
    });
  });

  return {
    canaryHits: async () => [
      ...hits,
      ...canaryLines(await recordedRequests()).slice(seenBefore),
    ],
  };
}

export const CANARY_SAME_ORIGIN = `${BASE_URL}${CANARY_PATH}`;
export const CANARY_EXTERNAL = `http://canary.example.invalid${CANARY_PATH}`;
