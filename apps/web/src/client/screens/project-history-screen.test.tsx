import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthErrorProvider } from "../contexts/auth-error-context";
import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { ProjectHistoryScreen } from "./project-history-screen";

const PROJECT_ID = "project-1";

function renderScreen() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/projects/${PROJECT_ID}/history`]}>
        <AuthErrorProvider>
          <ToastProvider>
            <Routes>
              <Route
                path="/projects/:projectId/history"
                element={<ProjectHistoryScreen />}
              />
            </Routes>
          </ToastProvider>
        </AuthErrorProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ProjectHistoryScreen", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows heading", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(
          JSON.stringify({ history: [], hasMore: false, nextCursor: null }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "プロジェクト履歴" }),
      ).toBeInTheDocument();
    });
  });

  it("shows empty state when no history", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(
          JSON.stringify({ history: [], hasMore: false, nextCursor: null }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByText("まだ操作履歴がありません。"),
      ).toBeInTheDocument();
    });
  });

  it("shows history entries", async () => {
    const mockHistory = [
      {
        __typename: "ProjectHistoryEntry",
        id: "act-1",
        storyId: "story-1",
        storyTitle: "Set up authentication",
        actorUserId: "user-1",
        actorName: "user@example.com",
        action: "created",
        fieldName: "story",
        oldValue: null,
        newValue: "Set up authentication",
        createdAt: "2026-01-03T10:00:00.000Z",
      },
      {
        __typename: "ProjectHistoryEntry",
        id: "act-2",
        storyId: "story-1",
        storyTitle: "Set up authentication",
        actorUserId: "user-1",
        actorName: "user@example.com",
        action: "field_changed",
        fieldName: "status",
        oldValue: "Unstarted",
        newValue: "Started",
        createdAt: "2026-01-04T10:00:00.000Z",
      },
    ];

    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(
          JSON.stringify({
            history: mockHistory,
            hasMore: false,
            nextCursor: null,
          }),
          {
            status: 200,
          },
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(screen.getAllByText("Set up authentication")).not.toHaveLength(0);
    });

    expect(screen.getAllByText("不明なユーザー")).toHaveLength(2);
    expect(screen.getByText("作成")).toBeInTheDocument();
    expect(screen.getByText("ステータス を変更")).toBeInTheDocument();
  });

  it("shows member avatars and falls back to initials for departed users", async () => {
    const base = {
      __typename: "ProjectHistoryEntry",
      storyId: "story-1",
      storyTitle: "Story",
      action: "created",
      fieldName: "story",
      oldValue: null,
      newValue: "Story",
      createdAt: "2026-01-03T10:00:00.000Z",
    };
    const mockHistory = [
      { ...base, id: "act-1", actorUserId: "user-1", actorName: "Alice" },
      { ...base, id: "act-2", actorUserId: null, actorName: "Zed Left" },
    ];

    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(
          JSON.stringify({
            history: mockHistory,
            hasMore: false,
            nextCursor: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/members")) {
        return new Response(
          JSON.stringify({
            members: [
              {
                userId: "user-1",
                displayName: "Alice",
                profileResolved: true,
                avatarUrl: "https://example.com/alice.png",
                gravatarUrl: null,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Alice" })).toHaveAttribute(
        "src",
        "https://example.com/alice.png",
      );
    });
    expect(screen.getByLabelText("Zed Left")).toHaveTextContent("ZL");
  });

  it("shows error on fetch failure", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(null, { status: 500 });
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByText("プロジェクト履歴の取得に失敗しました"),
      ).toBeInTheDocument();
    });
  });

  it("renders English labels without Japanese text when the language is en", async () => {
    await i18n.changeLanguage("en");
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(
          JSON.stringify({
            history: [
              {
                __typename: "ProjectHistoryEntry",
                id: "act-2",
                storyId: "story-1",
                storyTitle: "Set up authentication",
                actorUserId: "user-1",
                actorName: "user@example.com",
                action: "field_changed",
                fieldName: "status",
                oldValue: "Unstarted",
                newValue: "Started",
                createdAt: "2026-01-04T10:00:00.000Z",
              },
            ],
            hasMore: true,
            nextCursor: "c1",
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    const { container } = renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Changed Status")).toBeInTheDocument();
    });
    expect(screen.getByText("Show more")).toBeInTheDocument();
    expect(screen.getByText("Actor")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/);
  });

  it("shows the English load error when the language is en", async () => {
    await i18n.changeLanguage("en");
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/history")) {
        return new Response(null, { status: 500 });
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load project history"),
      ).toBeInTheDocument();
    });
  });

  it("shows a table skeleton first and keeps rows while loading more", async () => {
    const entry = {
      __typename: "ProjectHistoryEntry",
      id: "act-1",
      storyId: "story-1",
      storyTitle: "Kept story",
      actorUserId: null,
      actorName: "Alice",
      action: "created",
      fieldName: "story",
      oldValue: null,
      newValue: "Kept story",
      createdAt: "2026-01-03T10:00:00.000Z",
    };
    let historyRequests = 0;
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (!url.includes("/history")) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      historyRequests += 1;
      if (historyRequests > 1) return new Promise<Response>(() => {});
      return new Response(
        JSON.stringify({
          history: [entry],
          hasMore: true,
          nextCursor: "next",
        }),
        { status: 200 },
      );
    });

    renderScreen();

    expect(screen.getByTestId("skeleton-shape")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "さらに表示" }));

    expect(
      await screen.findByRole("button", { name: "読み込み中..." }),
    ).toBeDisabled();
    expect(screen.getAllByText("Kept story")).not.toHaveLength(0);
    expect(screen.queryByTestId("skeleton-shape")).not.toBeInTheDocument();
  });

  it("names each change of a decision with its question", async () => {
    const actions = ["requested", "answered", "acknowledged", "cancelled"];
    const history = actions.map((action) => ({
      __typename: "ProjectHistoryEntry",
      id: action,
      storyId: "story-1",
      storyTitle: "Story",
      actorUserId: "user-1",
      actorName: "Alice",
      action: `decision_${action}`,
      fieldName: "decision",
      oldValue: null,
      newValue: `#1 ${action}?`,
      createdAt: "2026-01-03T10:00:00.000Z",
    }));
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      const body = url.includes("/history")
        ? { history, hasMore: false, nextCursor: null }
        : { projects: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    });

    renderScreen();

    expect(await screen.findByText("判断を依頼")).toBeInTheDocument();
    expect(screen.getByText("要判断に回答")).toBeInTheDocument();
    expect(screen.getByText("回答を受信")).toBeInTheDocument();
    expect(screen.getByText("要判断を取り下げ")).toBeInTheDocument();
    for (const action of actions) {
      expect(screen.getByText(`#1 ${action}?`)).toBeInTheDocument();
    }
  });

  it("marks only the entries made through an agent, on the same actor", async () => {
    const base = {
      __typename: "ProjectHistoryEntry",
      storyId: "story-1",
      storyTitle: "Story",
      actorUserId: "user-1",
      actorName: "Alice",
      action: "created",
      fieldName: "story",
      oldValue: null,
      newValue: "Story",
      createdAt: "2026-01-03T10:00:00.000Z",
    };
    const history = [
      { ...base, id: "past" },
      { ...base, id: "plain", agentName: null },
      { ...base, id: "agent", agentName: "claude-code" },
      { ...base, id: "other", agentName: "my-agent" },
    ];
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      const body = url.includes("/history")
        ? { history, hasMore: false, nextCursor: null }
        : { projects: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(screen.getAllByText("Alice")).toHaveLength(4);
    });
    expect(
      screen
        .getAllByRole("button", { name: /経由$/ })
        .map((badge) => [
          badge.getAttribute("aria-label"),
          badge.dataset.agent,
        ]),
    ).toEqual([
      ["Claude Code 経由", "claude-code"],
      ["my-agent 経由", "unknown"],
    ]);
  });
});
