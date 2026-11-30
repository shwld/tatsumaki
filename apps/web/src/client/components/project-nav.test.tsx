import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter } from "react-router";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Layout } from "./layout";
import { resetProjectNameCacheForTests } from "../contexts/project-name-context";
import { i18n } from "../i18n/config";

function setWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
  });
}

function setup(path: string) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "/api/projects") {
      return new Response(
        JSON.stringify({ projects: [{ id: "p1", name: "Alpha" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(null, { status: 401 });
  });
  render(
    <MemoryRouter initialEntries={[path]}>
      <Layout>
        <div />
      </Layout>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetProjectNameCacheForTests();
  setWidth(1280);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("ja");
});

const destinations = [
  ["ストーリー", "Stories", "/projects/p1"],
  ["ベロシティ", "Velocity", "/projects/p1/velocity"],
  ["エピック", "Epics", "/projects/p1/epics"],
  ["ストーリーマップ", "Story Map", "/projects/p1/story-maps"],
  ["Artifacts", "Artifacts", "/projects/p1/artifacts"],
  ["メンバー", "Members", "/projects/p1/members"],
  ["設定", "Settings", "/projects/p1/settings"],
] as const;

describe.each([
  { layout: "wide", width: 1280, role: "link" },
  { layout: "narrow", width: 1024, role: "menuitem" },
] as const)("$layout project menu language", ({ layout, width, role }) => {
  it("follows a language switch for visible and accessible names", async () => {
    setWidth(width);
    setup("/projects/p1/settings");
    if (layout === "narrow") {
      await userEvent.click(screen.getByRole("button", { name: "メニュー" }));
    }
    for (const [ja, , href] of destinations) {
      expect(screen.getByRole(role, { name: ja })).toHaveAttribute(
        "href",
        href,
      );
    }

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    for (const [, en, href] of destinations) {
      expect(screen.getByRole(role, { name: en })).toHaveAttribute(
        "href",
        href,
      );
    }
    expect(screen.getByRole(role, { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByRole(role, { name: "Project History" })).toBeNull();
    if (layout === "narrow") {
      expect(screen.getByTestId("project-nav-toggle")).toHaveAccessibleName(
        "Menu",
      );
    }
  });
});

it("shows the same menu with project name on non-stories project screens and marks the current page", async () => {
  setup("/projects/p1/members");
  const nav = screen.getByRole("navigation", { name: "プロジェクトメニュー" });
  expect(nav).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByTestId("project-nav-name")).toHaveTextContent("Alpha"),
  );
  expect(screen.getByRole("link", { name: "ストーリー" })).toHaveAttribute(
    "href",
    "/projects/p1",
  );
  expect(screen.getByRole("link", { name: "メンバー" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(screen.queryByRole("link", { name: "プロジェクト履歴" })).toBeNull();
  expect(screen.getByRole("link", { name: "設定" })).not.toHaveAttribute(
    "aria-current",
  );
});

it("marks Stories as current on story detail screens", () => {
  setup("/projects/p1/stories/12");
  expect(screen.getByRole("link", { name: "ストーリー" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("is not rendered outside project routes", () => {
  setup("/projects");
  expect(
    screen.queryByRole("navigation", { name: "プロジェクトメニュー" }),
  ).toBeNull();
});

it("keeps the header compact at the desktop board breakpoint", async () => {
  setWidth(1024);
  setup("/projects/p1/members");
  expect(screen.queryByRole("link", { name: "ストーリー" })).toBeNull();
  await userEvent.click(screen.getByTestId("project-nav-toggle"));
  expect(
    await screen.findByRole("menuitem", { name: "ストーリー" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "メンバー" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("revalidates the cached project name on navigation so renames show up", async () => {
  let name = "Alpha";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input) === "/api/projects"
      ? new Response(JSON.stringify({ projects: [{ id: "p1", name }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      : new Response(null, { status: 401 }),
  );
  render(
    <MemoryRouter initialEntries={["/projects/p1/settings"]}>
      <Layout>
        <Link to="/projects/p1/history">go</Link>
      </Layout>
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(screen.getByTestId("project-nav-name")).toHaveTextContent("Alpha"),
  );
  name = "Beta";
  await userEvent.click(screen.getByRole("link", { name: "go" }));
  await waitFor(() =>
    expect(screen.getByTestId("project-nav-name")).toHaveTextContent("Beta"),
  );
});

it("is hidden on the invitation accept route until membership exists", () => {
  setup("/projects/p1/invitations/i1/accept");
  expect(
    screen.queryByRole("navigation", { name: "プロジェクトメニュー" }),
  ).toBeNull();
});
