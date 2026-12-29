import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { AgentDashboardScreen } from "./agent-dashboard-screen";

const counts = { Started: 0, Finished: 0, Delivered: 0, Rejected: 0 };

const story = (
  storyNumber: number,
  status: string,
  projectId: string,
  over: object = {},
) => ({
  id: `story-${storyNumber}`,
  projectId,
  storyNumber,
  title: `Story ${storyNumber}`,
  status,
  statusChangedAt: "2026-01-01 00:00:00",
  statusRevision: 3,
  isAssignedToMe: false,
  lastActivity: null,
  ...over,
});

const activity = (agentName: string) => ({
  actorName: "Alice",
  agentName,
  apiKeyName: null,
  actorChannel: "mcp",
  createdAt: "2026-01-01T00:00:00.000Z",
  member: null,
});

const DASHBOARD = {
  projects: [
    { id: "own", name: "Alpha", role: "owner", counts },
    { id: "read", name: "Beta", role: "viewer", counts },
  ],
  stories: [
    story(1, "Delivered", "own", { lastActivity: activity("codex") }),
    story(2, "Delivered", "read"),
    story(3, "Started", "own", {
      isAssignedToMe: true,
      lastActivity: activity("claude-code"),
    }),
    story(4, "Rejected", "read"),
  ],
  decisions: [],
};

function renderScreen() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ToastProvider>
          <AgentDashboardScreen />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const titles = () =>
  screen
    .queryAllByRole("link", { name: /^#\d/ })
    .map((link) => link.textContent);

const openFilters = () =>
  fireEvent.click(screen.getByRole("button", { name: /^絞り込み/ }));

const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name: label }), {
    target: { value },
  });

describe("AgentDashboardScreen", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) =>
      Response.json(init?.method === "PATCH" ? {} : DASHBOARD),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows acceptance first, then what is in progress, with links", async () => {
    renderScreen();

    await screen.findByRole("link", { name: "#1 Story 1" });
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual(["accept 待ち（Delivered）2", "進行中2", "プロジェクト"]);
    expect(titles()).toEqual([
      "#1 Story 1",
      "#2 Story 2",
      "#3 Story 3",
      "#4 Story 4",
    ]);
    expect(screen.getByRole("link", { name: "#1 Story 1" })).toHaveAttribute(
      "href",
      "/projects/own/stories/1",
    );
    expect(screen.getAllByRole("link", { name: "Alpha" })[0]).toHaveAttribute(
      "href",
      "/projects/own",
    );
    expect(screen.getByRole("button", { name: "Codex 経由" })).toBeVisible();
  });

  it("keeps the filters folded until they are opened", async () => {
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    openFilters();
    choose("状態", "Rejected");
    expect(
      screen.getByRole("button", { name: "絞り込み中 1" }),
    ).toBeInTheDocument();
  });

  it("filters by project, agent, status and assignment", async () => {
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });
    openFilters();

    choose("プロジェクト", "read");
    expect(titles()).toEqual(["#2 Story 2", "#4 Story 4"]);
    choose("プロジェクト", "");
    choose("エージェント", "claude-code");
    expect(titles()).toEqual(["#3 Story 3"]);
    choose("エージェント", "");
    choose("状態", "Rejected");
    expect(titles()).toEqual(["#4 Story 4"]);
    choose("状態", "");
    fireEvent.click(screen.getByLabelText("自分が担当のみ"));
    expect(titles()).toEqual(["#3 Story 3"]);
  });

  it("offers Accept and Reject to members only, and updates the story", async () => {
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });

    expect(screen.getAllByRole("button", { name: /Accept$/ })).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Alpha #1 Story 1 を Accept" }),
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/projects/own/stories/1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            status: "Accepted",
            expected: {
              status: "Delivered",
              statusRevision: DASHBOARD.stories[0]?.statusRevision,
            },
          }),
        }),
      );
    });
  });

  it("tells apart the same story number and title of two projects", async () => {
    const twin = { ...story(1, "Delivered", "own"), title: "Setup" };
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        projects: [
          { id: "own", name: "tatsumaki-blog", role: "owner", counts },
          {
            id: "other",
            name: "tatsumaki-control-plane",
            role: "owner",
            counts,
          },
        ],
        stories: [twin, { ...twin, id: "twin", projectId: "other" }],
        decisions: [],
      }),
    );
    renderScreen();

    expect(
      await screen.findByRole("button", {
        name: "tatsumaki-blog #1 Setup を Accept",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "tatsumaki-control-plane #1 Setup を Accept",
      }),
    ).toBeInTheDocument();
    for (const name of ["tatsumaki-blog", "tatsumaki-control-plane"]) {
      // The link of the row, then the one of the project list.
      expect(screen.getAllByTitle(name)[0]).toHaveTextContent(name);
    }
  });

  it("loads again when the person comes back", async () => {
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });
    expect(fetch).toHaveBeenCalledTimes(1);

    fireEvent.focus(window);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    fireEvent(window, new Event("visibilitychange"));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  });

  it("puts the decisions that wait first and marks their story", async () => {
    const decision = {
      number: 1,
      projectId: "own",
      storyId: "story-3",
      storyNumber: 3,
      storyTitle: "Story 3",
      storyStatus: "Started",
      isAssignedToMe: true,
      status: "open",
      question: "Which color?",
      context: "",
      components: [],
      answer: null,
      agentName: "claude-code",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ ...DASHBOARD, decisions: [decision] }),
    );
    renderScreen();

    await screen.findByRole("form", { name: "Which color?" });
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent(
      "要判断1",
    );
    // The row of the story and the row of its project.
    expect(screen.getByText("要判断", { selector: "li > span" })).toBeVisible();
    expect(screen.getByText("要判断 1")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "ストーリーを開く" }),
    ).toHaveAttribute("href", "/projects/own/stories/3");

    openFilters();
    choose("プロジェクト", "read");
    expect(
      screen.queryByRole("form", { name: "Which color?" }),
    ).not.toBeInTheDocument();
  });
});
