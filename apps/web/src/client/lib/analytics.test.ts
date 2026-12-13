import { describe, expect, it } from "vitest";

import appSource from "../App.tsx?raw";
import landingScript from "../../../public/assets/landing-analytics.js?raw";
import {
  REDIRECT_ROUTE_PATTERNS,
  TRACKED_ROUTE_PATTERNS,
  analyticsRoutePattern,
  externalReferrerOrigin,
} from "./analytics";

describe("analyticsRoutePattern", () => {
  it.each([
    ["/projects", "/projects"],
    ["/projects/new", "/projects/new"],
    ["/projects/01ABC", "/projects/:projectId"],
    ["/projects/01ABC/stories/42", "/projects/:projectId/stories/:storyNumber"],
    ["/nowhere/01ABC", "/other"],
    ["/", null],
    ["/projects/01ABC/stories", null],
    ["/projects/01ABC/stories/new", null],
  ])("%s -> %s", (pathname, expected) => {
    expect(analyticsRoutePattern(pathname)).toBe(expected);
  });

  it("covers every route declared by the app", () => {
    const declared = [...appSource.matchAll(/\bpath="([^"]+)"/g)]
      .map((match) => match[1]!)
      .filter((path) => path !== "*");

    expect([...new Set(declared)].sort()).toEqual(
      [...TRACKED_ROUTE_PATTERNS, ...REDIRECT_ROUTE_PATTERNS].sort(),
    );
  });
});

describe("externalReferrerOrigin", () => {
  it.each([
    ["https://example.com/search?q=secret", "https://example.com"],
    ["https://app.example/projects/01ABC", ""],
    ["", ""],
  ])("%s -> %s", (referrer, expected) => {
    expect(externalReferrerOrigin(referrer, "https://app.example")).toBe(
      expected,
    );
  });
});

describe("landing analytics script", () => {
  function run(search: string, referrer: string, containerId?: string) {
    const scripts: { src?: string }[] = [];
    const window: { dataLayer?: Record<string, unknown>[] } = {};
    const document = {
      referrer,
      querySelector: () => (containerId ? { content: containerId } : null),
      createElement: () => ({}),
      head: { append: (script: { src?: string }) => scripts.push(script) },
    };
    const location = { origin: "https://app.example", search };
    new Function("window", "document", "location", landingScript)(
      window,
      document,
      location,
    );
    return { dataLayer: window.dataLayer, scripts };
  }

  it("sends only utm parameters and the external referrer origin", () => {
    const { dataLayer, scripts } = run(
      "?utm_source=a&q=secret&utm_medium=b&token=t",
      "https://example.com/path?q=secret",
      "GTM-TEST",
    );

    const page = {
      page_location: "https://app.example/?utm_source=a&utm_medium=b",
      page_title: "/",
      page_referrer: "https://example.com",
    };
    expect(dataLayer?.slice(1)).toEqual([
      { event: "tatsumaki_init", ...page },
      { event: "tatsumaki_page_view", ...page },
    ]);
    expect(scripts.map((script) => script.src)).toEqual([
      "https://www.googletagmanager.com/gtm.js?id=GTM-TEST",
    ]);
  });

  it("does nothing without a container ID", () => {
    expect(run("", "")).toEqual({ dataLayer: undefined, scripts: [] });
  });
});
