import type { IncomingHttpHeaders } from "node:http";

export const CANARY_PATH = "/__canary/";

/** Where the proxy in front of the Worker lists what reached it. */
export const RECORDED_PATH = "/__recorded";

export type RecordedRequest = { path: string; headers: IncomingHttpHeaders };

const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * The answer has the right type for what asked, so a probe that gets through
 * really loads and a "blocked" result can only mean it was refused.
 */
export function canaryAnswer(pathname: string): {
  contentType: string;
  body: string | Buffer;
} {
  const name = pathname.split("/").pop() ?? "";
  if (name === "image") return { contentType: "image/png", body: PIXEL_PNG };
  // Says that it ran, so "the worker started" is not inferred from silence.
  if (name === "worker.js") {
    return {
      contentType: "text/javascript; charset=utf-8",
      body: 'postMessage("ran");',
    };
  }
  if (name === "script" || name === "module.js" || name === "sw.js") {
    return {
      contentType: "text/javascript; charset=utf-8",
      body: "/* canary */",
    };
  }
  if (name === "style")
    return { contentType: "text/css; charset=utf-8", body: "/* canary */" };
  if (name === "frame")
    return {
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><title>canary</title>",
    };
  return { contentType: "text/plain; charset=utf-8", body: "canary" };
}
