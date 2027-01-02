import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthErrorProvider } from "../contexts/auth-error-context";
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

  it("locks only the row being decided, until its list is reloaded", async () => {
    const rows = [
      story(1, "Delivered", "own"),
      story(2, "Delivered", "own"),
      story(5, "Delivered", "own"),
    ];
    let listed = rows;
    const respond = new Map<string, (response: Response) => void>();
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (init?.method !== "PATCH") {
        return Response.json({ ...DASHBOARD, stories: listed });
      }
      return new Promise<Response>((resolve) => {
        respond.set(String(input), resolve);
      });
    });
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });
    const accept = (number: number) =>
      screen.getByRole("button", {
        name: i18n.t("agentDashboardScreen.acceptStory", {
          project: "Alpha",
          number,
          title: `Story ${number}`,
        }),
      });
    const reject = (number: number) =>
      screen.getByRole("button", {
        name: i18n.t("agentDashboardScreen.rejectStory", {
          project: "Alpha",
          number,
          title: `Story ${number}`,
        }),
      });

    fireEvent.click(accept(1));
    await waitFor(() => expect(accept(1)).toBeDisabled());
    expect(reject(1)).toBeDisabled();
    expect(accept(2)).toBeEnabled();
    expect(reject(2)).toBeEnabled();

    fireEvent.click(accept(2));
    await waitFor(() => expect(respond.size).toBe(2));
    expect(accept(1)).toBeDisabled();
    expect(accept(5)).toBeEnabled();

    // The first is done while the second is still on its way.
    listed = rows.slice(1);
    respond.get("/api/projects/own/stories/1")!(Response.json({}));
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "#1 Story 1" }),
      ).not.toBeInTheDocument(),
    );
    expect(accept(2)).toBeDisabled();

    // Only the refused one says so, and it can be tried again.
    respond.get("/api/projects/own/stories/2")!(
      new Response(null, { status: 409 }),
    );
    await waitFor(() => expect(accept(2)).toBeEnabled());
    expect(
      screen.getAllByText(i18n.t("agentDashboardScreen.decideConflict")),
    ).toHaveLength(1);
    expect(accept(5)).toBeEnabled();
  });

  it("keeps both rows locked until the reload that follows both", async () => {
    const rows = [story(1, "Delivered", "own"), story(2, "Delivered", "own")];
    const patched = new Map<string, (response: Response) => void>();
    const reloads: ((response: Response) => void)[] = [];
    let holdReloads = false;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (init?.method === "PATCH") {
        return new Promise<Response>((resolve) => {
          patched.set(String(input), resolve);
        });
      }
      if (!holdReloads) {
        return Response.json({ ...DASHBOARD, stories: rows });
      }
      return new Promise<Response>((resolve) => {
        reloads.push(resolve);
      });
    });
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });
    const accept = (number: number) =>
      screen.getByRole("button", {
        name: i18n.t("agentDashboardScreen.acceptStory", {
          project: "Alpha",
          number,
          title: `Story ${number}`,
        }),
      });

    fireEvent.click(accept(1));
    fireEvent.click(accept(2));
    await waitFor(() => expect(patched.size).toBe(2));
    holdReloads = true;
    patched.get("/api/projects/own/stories/1")!(Response.json({}));
    await waitFor(() => expect(reloads).toHaveLength(1));
    patched.get("/api/projects/own/stories/2")!(Response.json({}));
    // The second reload replaces the first one, which predates that write.
    await waitFor(() => expect(reloads).toHaveLength(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(accept(1)).toBeDisabled();
    expect(accept(2)).toBeDisabled();

    reloads[1]!(Response.json({ ...DASHBOARD, stories: [] }));
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "#1 Story 1" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows where a story is reviewed in every section", async () => {
    const url = "https://github.com/acme/app/pull/1";
    vi.mocked(globalThis.fetch).mockImplementation(async () =>
      Response.json({
        ...DASHBOARD,
        stories: [
          story(1, "Delivered", "own", {
            reviewUrls: [{ type: "github", url }],
          }),
          story(2, "Started", "own", {
            reviewUrls: [{ type: "github", url: `${url}0` }],
          }),
        ],
      }),
    );
    renderScreen();
    await screen.findByRole("link", { name: "#1 Story 1" });
    expect(
      screen.getByRole("link", { name: `レビュー URL を開く: ${url}` }),
    ).toHaveAttribute("href", url);
    expect(
      screen.getByRole("link", { name: `レビュー URL を開く: ${url}0` }),
    ).toBeInTheDocument();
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

  it("counts only the decisions that wait and lists them first", async () => {
    const answered = {
      number: 1,
      projectId: "own",
      storyId: "story-3",
      storyNumber: 3,
      storyTitle: "Story 3",
      storyStatus: "Started",
      isAssignedToMe: true,
      status: "answered",
      question: "Which color?",
      context: "",
      components: [],
      answer: { values: {} },
      agentName: "claude-code",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const open = {
      ...answered,
      number: 2,
      status: "open",
      question: "Which size?",
      answer: null,
    };
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ ...DASHBOARD, decisions: [answered, open] }),
    );
    renderScreen();

    const waiting = await screen.findByRole("form", { name: "Which size?" });
    const line = screen.getByRole("button", { name: /Which color\?/ });
    expect(line).toHaveAttribute("aria-expanded", "false");
    expect(waiting.compareDocumentPosition(line)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent(
      "要判断1",
    );
  });

  it("keeps the end of a long project name in an answered line", async () => {
    const name = "revelup-cardgame-production";
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        ...DASHBOARD,
        projects: [{ id: "own", name, role: "owner", counts }],
        stories: [],
        decisions: [
          {
            number: 1,
            projectId: "own",
            storyId: "story-3",
            storyNumber: 3,
            storyTitle: "Story 3",
            status: "answered",
            question: "Which color?",
            context: "",
            components: [],
            answer: { values: {} },
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    );
    renderScreen();

    await screen.findByRole("button", { name: /Which color\?/ });
    // The end is a part of its own, which is never cut.
    expect(screen.getByText("uction")).toHaveClass("shrink-0");
    expect(screen.getByText("uction").parentElement).toHaveAttribute(
      "title",
      name,
    );
  });

  it("shows the answered lines when none waits", async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        ...DASHBOARD,
        decisions: [
          {
            number: 1,
            projectId: "own",
            storyId: "story-3",
            storyNumber: 3,
            storyTitle: "Story 3",
            status: "answered",
            question: "Which color?",
            context: "",
            components: [],
            answer: { values: {} },
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    );
    renderScreen();

    await screen.findByRole("button", { name: /Which color\?/ });
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent(
      "要判断0",
    );
    expect(screen.queryByText("要判断", { selector: "li > span" })).toBeNull();
  });
});

const detail = (projectId: string, storyNumber: number) => ({
  ...story(storyNumber, "Delivered", projectId),
  type: "feature",
  description: "",
  labels: [],
  ownerIds: [],
  requesterId: null,
  storyPoint: null,
  releaseDate: null,
  archivedAt: null,
  isBlocked: false,
  blockingStories: [],
  blockedStories: [],
});

function PaneProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="location">
        {`${location.pathname}${location.search}`}
      </output>
      <button type="button" onClick={() => navigate(-1)}>
        back
      </button>
    </>
  );
}

describe("AgentDashboardScreen story pane", () => {
  const answers = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const found = /^\/api\/projects\/(\w+)\/stories\/(\d+)$/.exec(url);
    if (found) {
      const value = detail(found[1] ?? "", Number(found[2]));
      return Response.json({ story: value });
    }
    const usage = /^\/api\/projects\/(\w+)\/usage$/.exec(url);
    if (usage) {
      return Response.json({
        access: { kind: usage[1] === "shut" ? "read_only" : "available" },
        role: usage[1] === "read" ? "viewer" : "owner",
      });
    }
    if (url === "/api/agent-dashboard") return Response.json(DASHBOARD);
    return Response.json(init?.method ? {} : { timeline: [] });
  };

  beforeEach(async () => {
    await i18n.changeLanguage("ja");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
      answers(input, init),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderAt = (path = "/agent-dashboard") => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <AuthErrorProvider>
            <ToastProvider>
              <AgentDashboardScreen />
              <PaneProbe />
            </ToastProvider>
          </AuthErrorProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  const row = (number: number) =>
    screen.findByRole("link", { name: `#${number} Story ${number}` });
  const pane = () =>
    screen.queryByRole("complementary", { name: "ストーリーの詳細" });
  const location = () => screen.getByLabelText("location").textContent;
  const titleField = () => screen.findByRole("textbox", { name: "タイトル" });

  it("opens, switches and closes without leaving the list", async () => {
    renderAt();

    fireEvent.click(await row(1));
    expect(await titleField()).toHaveValue("Story 1");
    expect(location()).toBe("/agent-dashboard?story=own%3A1");

    fireEvent.click(await row(3));
    await waitFor(async () =>
      expect(await titleField()).toHaveValue("Story 3"),
    );
    expect(location()).toBe("/agent-dashboard?story=own%3A3");

    fireEvent.click(await row(3));
    expect(pane()).not.toBeInTheDocument();

    fireEvent.click(await row(1));
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(pane()).not.toBeInTheDocument();

    fireEvent.click(await row(1));
    fireEvent.keyDown(await titleField(), { key: "Escape" });
    expect(pane()).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(pane()).not.toBeInTheDocument();
    expect(location()).toBe("/agent-dashboard");
  });

  it("follows the address, also when going back", async () => {
    renderAt("/agent-dashboard?story=own:1");
    expect(await titleField()).toHaveValue("Story 1");

    fireEvent.click(await row(3));
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await waitFor(async () =>
      expect(await titleField()).toHaveValue("Story 1"),
    );
  });

  it("ignores an address that does not name a story", async () => {
    renderAt("/agent-dashboard?story=..%2Fusage%3A1");
    await row(1);
    expect(pane()).not.toBeInTheDocument();
  });

  it("leaves a modified or middle click to the link", async () => {
    renderAt();
    const link = await row(1);

    fireEvent.click(link, { ctrlKey: true });
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { button: 1 });
    expect(pane()).not.toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/projects/own/stories/1");
  });

  it.each([
    ["a viewer", "read", 2],
    ["a read-only project", "shut", 2],
  ])("locks editing for %s", async (_name, projectId, number) => {
    renderAt(`/agent-dashboard?story=${projectId}:${number}`);

    expect(await titleField()).toBeDisabled();
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(`/api/projects/${projectId}/usage`),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await titleField()).toBeDisabled();
  });

  it("leaves accept and reject to the guarded buttons of the list", async () => {
    renderAt("/agent-dashboard?story=own:1");
    await titleField();

    for (const name of ["受け入れ済み", "リジェクト"]) {
      expect(screen.getByRole("option", { name })).toBeDisabled();
    }
  });

  it("keeps the focus inside a pane that covers the screen", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderAt();
    const link = await row(1);
    link.focus();
    fireEvent.click(link);
    await titleField();

    const dialog = screen.getByRole("dialog", { name: "ストーリーの詳細" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(link.closest("[inert]")).not.toBeNull();
    expect(dialog.closest("[inert]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(link.closest("[inert]")).toBeNull();
    expect(link).toHaveFocus();
    vi.unstubAllGlobals();
  });

  it("reloads the list after a change made in the pane", async () => {
    renderAt("/agent-dashboard?story=own:1");
    const field = await titleField();
    await waitFor(() => expect(field).toBeEnabled());
    const loads = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => url === "/api/agent-dashboard").length;
    expect(loads()).toBe(1);

    fireEvent.change(field, { target: { value: "Renamed" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);

    await waitFor(() => expect(loads()).toBe(2));
  });
});
