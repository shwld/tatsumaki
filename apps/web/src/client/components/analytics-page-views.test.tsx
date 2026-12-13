// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { AnalyticsPageViews } from "./analytics-page-views";

let navigate: NavigateFunction;

function CaptureNavigate() {
  navigate = useNavigate();
  return null;
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AnalyticsPageViews />
      <CaptureNavigate />
    </MemoryRouter>,
  );
}

function enableAnalytics() {
  const meta = document.createElement("meta");
  meta.name = "gtm-container-id";
  meta.content = "GTM-TEST";
  document.head.appendChild(meta);
}

function pageViews() {
  return (window.dataLayer ?? []).filter(
    (entry) => entry.event === "tatsumaki_page_view",
  );
}

describe("AnalyticsPageViews", () => {
  afterEach(() => {
    cleanup();
    document.head.innerHTML = "";
    delete window.dataLayer;
  });

  it("does nothing without a container ID", () => {
    renderAt("/projects");

    expect(window.dataLayer).toBeUndefined();
    expect(document.querySelector("script")).toBeNull();
  });

  it("sends one view per route change without IDs, queries or tokens", () => {
    enableAnalytics();
    renderAt("/invite#secret-token");
    act(() => void navigate("/projects/01SECRET?q=secret-word"));
    act(() => void navigate("/projects/01SECRET?q=another"));
    act(() => void navigate("/projects/01SECRET/stories"));
    act(() => void navigate("/projects/01SECRET/stories/4242"));

    const origin = window.location.origin;
    expect(pageViews()).toEqual(
      [
        "/invite",
        "/projects/:projectId",
        "/projects/:projectId/stories/:storyNumber",
      ].map((pattern) => ({
        event: "tatsumaki_page_view",
        page_location: `${origin}${pattern}`,
        page_title: pattern,
        page_referrer: "",
      })),
    );
    expect(JSON.stringify(window.dataLayer)).not.toMatch(
      /secret|01SECRET|4242/i,
    );
    expect(
      window.dataLayer?.filter((entry) => entry.event === "tatsumaki_init"),
    ).toHaveLength(1);
    expect(document.querySelectorAll("script")).toHaveLength(1);
  });
});
