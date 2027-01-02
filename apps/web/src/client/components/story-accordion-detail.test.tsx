import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import type {
  Story,
  StoryTimelineCommentEntry,
  StoryTimelineEntry,
} from "../types/story";
import { StoryAccordionDetail } from "./story-accordion-detail";

const mockedTimeline: StoryTimelineEntry[] = [];
const mockedRefresh = vi.fn();

const mockViewer = vi.hoisted(() => ({
  id: "github|author",
  displayName: "Author",
  email: "author@example.com",
  avatarUrl: null as string | null,
  gravatarUrl: "",
}));

vi.mock("../hooks/use-current-user", () => ({
  useCurrentUser: () => ({
    user: {
      id: mockViewer.id,
      displayName: mockViewer.displayName,
      email: mockViewer.email,
      avatarUrl: mockViewer.avatarUrl,
      gravatarUrl: mockViewer.gravatarUrl,
    },
    isLoading: false,
  }),
}));

const mockReadOnly = vi.hoisted(() => ({ value: false }));

vi.mock("../contexts/project-usage-context", () => ({
  useProjectReadOnly: () => mockReadOnly.value,
}));

const mockStoryDetail = vi.hoisted(() => ({ story: null as Story | null }));

vi.mock("../hooks/use-story-detail", () => ({
  useStoryDetail: () => ({
    story: mockStoryDetail.story,
    isLoading: false,
    error: null,
  }),
  useStoryTimeline: () => ({
    timeline: mockedTimeline,
    isLoading: false,
    error: null,
    refresh: mockedRefresh,
    loadMore: vi.fn(),
    hasMore: false,
    isLoadingMore: false,
  }),
}));

const mockProjectBootstrapData = vi.hoisted(() => ({
  project: {
    pointScale: [0, 1, 2, 3, 5, 8, 13],
    estimateBugs: true,
    estimateChores: true,
  },
  projectLabels: [] as Array<{
    __typename: "ProjectLabel";
    id: string;
    projectId: string;
    name: string;
    color: string;
    createdAt: string;
    updatedAt: string;
  }>,
  memberOptions: [] as Array<{
    id: string;
    displayName: string;
    avatarUrl: string | null;
    gravatarUrl: string;
  }>,
}));

vi.mock("../hooks/use-project-bootstrap", () => ({
  useProjectBootstrap: () => ({ data: mockProjectBootstrapData }),
}));

function baselineFetchResponse(url: string): Response | null {
  if (url.includes("/attachments")) {
    return new Response(JSON.stringify({ attachments: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  if (url.match(/\/api\/projects\/[^/]+\/stories(\?.*)?$/)) {
    return new Response(JSON.stringify({ stories: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

vi.mock("./rich-text-editor", () => ({
  RichTextEditor: ({
    value,
    onChange,
    mentionCandidates = [],
  }: {
    value: string;
    onChange: (value: string) => void;
    mentionCandidates?: Array<{
      id: string;
      displayName: string;
      profileResolved: boolean;
      avatarUrl: string | null;
      gravatarUrl: string | null;
    }>;
  }) => (
    <div>
      <textarea
        role="textbox"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div data-testid="mention-candidates">
        {mentionCandidates.map((c) => c.id).join(",")}
      </div>
    </div>
  ),
}));

function renderDetail(
  onStoryUpdated?: (story: Story) => void,
  mentionCandidates: Array<{
    id: string;
    displayName: string;
    profileResolved: boolean;
    avatarUrl: string | null;
    gravatarUrl: string | null;
  }> = [],
  story: Story = createStory(),
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <AuthErrorProvider>
        <ToastProvider>
          <StoryAccordionDetail
            story={story}
            mentionCandidates={mentionCandidates}
            onStoryUpdated={onStoryUpdated}
          />
        </ToastProvider>
      </AuthErrorProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { rerender: () => view.rerender(tree()) };
}

function createStory(): Story {
  return {
    __typename: "Story" as const,
    id: "story-1",
    storyNumber: 1,
    projectId: "project-1",
    title: "Story title",
    description: "description",
    type: "feature" as const,
    status: "Started" as const,
    statusChangedAt: "2026-01-01T00:00:00.000Z",
    storyPoint: 3,
    labels: [],
    iterationId: null,
    isIcebox: false,
    ownerIds: [],
    requesterId: null,
    releaseDate: null,
    position: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("StoryAccordionDetail", () => {
  afterEach(() => {
    void i18n.changeLanguage("ja");
    vi.useRealTimers();
    mockedTimeline.splice(0, mockedTimeline.length);
    mockedRefresh.mockReset();
    vi.unstubAllGlobals();
    mockViewer.id = "github|author";
    mockViewer.displayName = "Author";
    mockViewer.email = "author@example.com";
    mockProjectBootstrapData.projectLabels = [];
    mockProjectBootstrapData.memberOptions = [];
    mockStoryDetail.story = null;
    mockReadOnly.value = false;
  });

  it("shows archived stories read-only and restores them", async () => {
    const story = { ...createStory(), archivedAt: "2026-11-03T00:00:00.000Z" };
    const updated = vi.fn();
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith("/unarchive"))
        return new Response(
          JSON.stringify({ story: { ...story, archivedAt: null } }),
          { status: 200 },
        );
      return (
        baselineFetchResponse(String(url)) ??
        new Response(null, { status: 404 })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    renderDetail(updated, [], story);
    expect(screen.getByText("アーカイブ済み")).toBeInTheDocument();
    expect(screen.queryByLabelText("タイトル")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "アーカイブ解除" }));
    await waitFor(() =>
      expect(updated).toHaveBeenCalledWith(
        expect.objectContaining({ archivedAt: null }),
      ),
    );
  });

  it("edits and clears the planned date of a release marker", async () => {
    const story: Story = {
      ...createStory(),
      type: "release",
      releaseDate: "2026-12-01",
    };
    const patched: unknown[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          const fields = JSON.parse(String(init.body));
          patched.push(fields);
          return new Response(
            JSON.stringify({ story: { ...story, ...fields } }),
            {
              status: 200,
            },
          );
        }
        return (
          baselineFetchResponse(String(input)) ??
          new Response("{}", { status: 500 })
        );
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    renderDetail(undefined, [], story);

    const dateInput = screen.getByLabelText("リリース予定日");
    expect(dateInput).toHaveValue("2026-12-01");
    fireEvent.change(dateInput, { target: { value: "2027-01-15" } });
    expect(patched).toEqual([]);
    fireEvent.blur(dateInput);
    await waitFor(() =>
      expect(patched).toContainEqual({ releaseDate: "2027-01-15" }),
    );

    fireEvent.change(dateInput, { target: { value: "2027-02-01" } });
    const clear = screen.getByRole("button", { name: "予定日を解除" });
    expect(fireEvent.mouseDown(clear)).toBe(false);
    fireEvent.click(clear);
    await waitFor(() => expect(patched).toContainEqual({ releaseDate: null }));
    expect(patched).not.toContainEqual({ releaseDate: "2027-02-01" });
  });

  it("clears the planned date by keyboard without saving the draft first", async () => {
    const story: Story = {
      ...createStory(),
      type: "release",
      releaseDate: "2026-12-01",
    };
    const patched: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          const fields = JSON.parse(String(init.body));
          patched.push(fields);
          return new Response(
            JSON.stringify({ story: { ...story, ...fields } }),
            { status: 200 },
          );
        }
        return (
          baselineFetchResponse(String(input)) ??
          new Response("{}", { status: 500 })
        );
      }),
    );

    renderDetail(undefined, [], story);

    const dateInput = screen.getByLabelText("リリース予定日");
    const clear = screen.getByRole("button", { name: "予定日を解除" });
    fireEvent.change(dateInput, { target: { value: "2027-02-01" } });
    fireEvent.blur(dateInput, { relatedTarget: clear });
    fireEvent.click(clear);
    await waitFor(() => expect(patched).toEqual([{ releaseDate: null }]));
  });

  it("saves the edited planned date when focus tabs past the clear button", async () => {
    const story: Story = {
      ...createStory(),
      type: "release",
      releaseDate: "2026-12-01",
    };
    const patched: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          const fields = JSON.parse(String(init.body));
          patched.push(fields);
          return new Response(
            JSON.stringify({ story: { ...story, ...fields } }),
            { status: 200 },
          );
        }
        return (
          baselineFetchResponse(String(input)) ??
          new Response("{}", { status: 500 })
        );
      }),
    );

    renderDetail(undefined, [], story);

    const dateInput = screen.getByLabelText("リリース予定日");
    const clear = screen.getByRole("button", { name: "予定日を解除" });
    fireEvent.change(dateInput, { target: { value: "2027-02-01" } });
    fireEvent.blur(dateInput, { relatedTarget: clear });
    expect(patched).toEqual([]);
    fireEvent.blur(clear, { relatedTarget: document.body });
    await waitFor(() =>
      expect(patched).toEqual([{ releaseDate: "2027-02-01" }]),
    );
  });

  it("does not show a planned date field for other story types", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (input: RequestInfo | URL) =>
          baselineFetchResponse(String(input)) ??
          new Response("{}", { status: 500 }),
      ),
    );
    renderDetail();
    expect(screen.queryByLabelText("リリース予定日")).not.toBeInTheDocument();
  });

  it("shows status select with selectable statuses", () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return baselineFetchResponse(url) ?? new Response("{}", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    const statusSelect = screen.getByLabelText("ステータス");
    expect(statusSelect).toHaveValue("Started");
    for (const name of [
      "未着手",
      "着手中",
      "完了",
      "デリバリー済み",
      "受け入れ済み",
      "リジェクト",
    ]) {
      expect(screen.getByRole("option", { name })).toBeInTheDocument();
    }
  });

  it("switches an open accordion detail from Japanese to English", async () => {
    mockedTimeline.push({
      __typename: "StoryTimelineActivityEntry",
      entryType: "activity",
      id: "activity-1",
      storyId: "story-1",
      actorUserId: "github|author",
      actorName: "Author",
      agentName: null,
      actorChannel: null,
      apiKeyName: null,
      action: "field_changed",
      fieldName: "title",
      oldValue: "Old",
      newValue: "New",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return baselineFetchResponse(url) ?? new Response("{}", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    expect(screen.getByLabelText("ステータス")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "添付ファイル" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "ブロッカー" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "タイムライン" }),
    ).toBeInTheDocument();

    await i18n.changeLanguage("en");

    await waitFor(() => {
      expect(screen.getByLabelText("Status")).toBeInTheDocument();
    });
    expect(screen.getByRole("option", { name: "Started" })).toBeInTheDocument();
    expect(screen.getByText("Select labels")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Description" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Attachments" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Blockers" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Timeline" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Changed Title from Old to New"),
    ).toBeInTheDocument();
  });

  it("marks only the timeline entries made through an agent", () => {
    const activity = {
      __typename: "StoryTimelineActivityEntry",
      entryType: "activity",
      storyId: "story-1",
      actorUserId: "github|author",
      actorName: "Author",
      action: "field_changed",
      fieldName: "title",
      oldValue: "Old",
      newValue: "New",
      actorChannel: null,
      apiKeyName: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    } as const;
    mockedTimeline.push(
      { ...activity, id: "plain", agentName: null },
      { ...activity, id: "agent", agentName: "codex" },
      { ...createComment("past"), agentName: null },
      { ...createComment("by-agent"), agentName: "my-agent" },
    );

    renderDetail();

    expect(screen.getAllByText("Author")).toHaveLength(2);
    expect(
      screen
        .getAllByRole("button", { name: /経由$/ })
        .map((badge) => badge.getAttribute("aria-label")),
    ).toEqual(["Codex 経由", "my-agent 経由"]);
  });

  it.each([
    [
      { agentName: "codex", apiKeyName: "ci", actorChannel: "cli" },
      "Codex 経由",
    ],
    [{ apiKeyName: "ci", actorChannel: "cli" }, "API キー「ci」経由"],
    [{ actorChannel: "cli" }, "tm 経由"],
    [{ actorChannel: "mcp" }, "MCP 経由"],
    [{ actorChannel: "web" }, "Web 経由"],
  ] as const)("shows the most specific origin of %o", (origin, label) => {
    mockedTimeline.push({
      ...createComment("origin"),
      agentName: null,
      ...origin,
    });

    renderDetail();

    expect(screen.getByRole("button", { name: /経由$/ })).toHaveAccessibleName(
      label,
    );
  });

  it("shows comment controls when author id matches viewer after trimming whitespace", () => {
    mockedTimeline.push(
      createComment("comment-trim", "sample", "  github|author  "),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 200 })
        );
      }),
    );

    renderDetail();

    expect(screen.getByRole("button", { name: "削除" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "編集" })).toBeInTheDocument();
  });

  it("shows the member's name on the viewer's own comment saved with another sign-in email", () => {
    mockProjectBootstrapData.memberOptions = [
      {
        id: "github|author",
        displayName: "Author",
        avatarUrl: "https://example.com/author.png",
        gravatarUrl: "",
      },
    ];
    mockedTimeline.push({
      ...createComment("comment-other-email"),
      actorName: "another-login@example.com",
    });

    renderDetail();

    expect(screen.getByText("Author")).toBeInTheDocument();
    expect(screen.queryByText("不明なユーザー")).not.toBeInTheDocument();
    expect(
      screen.queryByText("another-login@example.com"),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('img[src="https://example.com/author.png"]'),
    ).not.toBeNull();
  });

  it("hides comment controls when author id differs even after trimming whitespace", () => {
    mockViewer.id = "github|author";
    mockViewer.email = "author@example.com";
    mockedTimeline.push(
      createComment("comment-other-ws", "sample", "  github|someone-else  "),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 200 })
        );
      }),
    );

    renderDetail();

    expect(
      screen.queryByRole("button", { name: "削除" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "編集" }),
    ).not.toBeInTheDocument();
  });

  it("hides comment edit and delete when the viewer is not the author", () => {
    mockViewer.id = "viewer-other";
    mockViewer.email = "viewer@example.com";
    mockedTimeline.push(
      createComment("comment-other", "sample", "github|author"),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 200 })
        );
      }),
    );

    renderDetail();

    expect(
      screen.queryByRole("button", { name: "削除" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "編集" }),
    ).not.toBeInTheDocument();
  });

  it("deletes a comment from accordion detail", async () => {
    mockedTimeline.push(createComment("comment-1"));
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const baseline = baselineFetchResponse(url);
      if (baseline) {
        return baseline;
      }
      return new Response(null, {
        status: 204,
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/projects/project-1/stories/1/comments/comment-1",
        expect.objectContaining({
          method: "DELETE",
        }),
      );
      expect(mockedRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it("shows an error toast when comment delete fails", async () => {
    mockedTimeline.push(createComment("comment-2"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const baseline = baselineFetchResponse(url);
        if (baseline) {
          return baseline;
        }
        return new Response(JSON.stringify({ error: "delete failed" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    await waitFor(() => {
      expect(
        screen.getByText("コメントの削除に失敗しました"),
      ).toBeInTheDocument();
    });
  });

  it("passes mention candidates to editor fields", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 500 })
        );
      }),
    );
    renderDetail(undefined, [
      {
        id: "github|member-1",
        displayName: "Member One",
        profileResolved: true,
        avatarUrl: null,
        gravatarUrl: null,
      },
      {
        id: "github|member-2",
        displayName: "Member Two",
        profileResolved: true,
        avatarUrl: null,
        gravatarUrl: null,
      },
    ]);

    const mentions = screen.getAllByTestId("mention-candidates");
    expect(mentions.length).toBeGreaterThan(0);
    for (const element of mentions) {
      expect(element).toHaveTextContent("github|member-1,github|member-2");
    }
  });

  it("renders resolvable mention ids in comment body as display names", () => {
    mockedTimeline.push(
      createComment(
        "comment-mention",
        "hello @github|member-1 and @unknown-id",
      ),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 200 })
        );
      }),
    );

    renderDetail(undefined, [
      {
        id: "github|member-1",
        displayName: "Member One",
        profileResolved: true,
        avatarUrl: null,
        gravatarUrl: null,
      },
    ]);

    const commentItems = screen.getAllByRole("listitem");
    expect(commentItems[0]).toHaveTextContent(
      "hello @Member One and @unknown-id",
    );
  });

  it("escapes markdown characters in resolved display names", () => {
    mockedTimeline.push(
      createComment("comment-escaped", "hello @github|member-1"),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 200 })
        );
      }),
    );

    renderDetail(undefined, [
      {
        id: "github|member-1",
        displayName: "Member_[One]",
        profileResolved: true,
        avatarUrl: null,
        gravatarUrl: null,
      },
    ]);

    const commentItems = screen.getAllByRole("listitem");
    expect(commentItems[0]).toHaveTextContent("@Member_[One]");
  });

  it("does not rewrite emails or inline code mentions", () => {
    mockedTimeline.push(
      createComment(
        "comment-non-target",
        "mail test@example.com and `@github|member-1`",
      ),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        return (
          baselineFetchResponse(url) ?? new Response("{}", { status: 200 })
        );
      }),
    );

    renderDetail(undefined, [
      {
        id: "github|member-1",
        displayName: "Member One",
        profileResolved: true,
        avatarUrl: null,
        gravatarUrl: null,
      },
    ]);

    expect(screen.getByText("test@example.com")).toBeInTheDocument();
    expect(screen.getByText("@github|member-1")).toBeInTheDocument();
  });

  it("patches story immediately when label is toggled", async () => {
    mockProjectBootstrapData.projectLabels = [
      {
        __typename: "ProjectLabel",
        id: "label-1",
        projectId: "project-1",
        name: "urgent",
        color: "#ef4444",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const baseline = baselineFetchResponse(url);
      if (baseline) {
        return baseline;
      }
      return new Response(
        JSON.stringify({
          story: { ...createStory(), labels: ["urgent"] },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    const triggerButton = screen.getByText("ラベルを選択");
    fireEvent.click(triggerButton);

    const urgentOption = await screen.findByText("urgent");
    fireEvent.click(urgentOption);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/projects/project-1/stories/1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ labelIds: ["label-1"] }),
        }),
      );
    });
  });

  it("shows labels that arrive with the story detail after opening from a summary without labels", () => {
    mockProjectBootstrapData.projectLabels = [
      {
        __typename: "ProjectLabel",
        id: "label-1",
        projectId: "project-1",
        name: "urgent",
        color: "#ef4444",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    const { rerender } = renderDetail();
    expect(screen.getByText("ラベルを選択")).toBeTruthy();

    mockStoryDetail.story = {
      ...createStory(),
      labels: [{ id: "label-1", name: "urgent" }],
    };
    rerender();

    expect(screen.queryByText("ラベルを選択")).toBeNull();
    expect(screen.getByText("urgent")).toBeTruthy();
  });

  it("applies labels from a story detail that arrived while a save was pending once the save finishes", async () => {
    mockProjectBootstrapData.projectLabels = [
      {
        __typename: "ProjectLabel",
        id: "label-1",
        projectId: "project-1",
        name: "urgent",
        color: "#ef4444",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    let finishPatch: (response: Response) => void = () => {};
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const baseline = baselineFetchResponse(String(input));
      if (baseline) {
        return Promise.resolve(baseline);
      }
      return new Promise<Response>((resolve) => {
        finishPatch = resolve;
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { rerender } = renderDetail();

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "Updated story title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/projects/project-1/stories/1",
        expect.objectContaining({ method: "PATCH" }),
      );
    });

    mockStoryDetail.story = {
      ...createStory(),
      labels: [{ id: "label-1", name: "urgent" }],
    };
    rerender();
    expect(screen.getByText("ラベルを選択")).toBeTruthy();

    finishPatch(
      new Response(
        JSON.stringify({
          story: {
            ...createStory(),
            title: "Updated story title",
            labels: [{ id: "label-1", name: "urgent" }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    expect(await screen.findByText("urgent")).toBeTruthy();
    expect(screen.queryByText("ラベルを選択")).toBeNull();
  });

  it("patches story status when status select changes", async () => {
    const onStoryUpdated = vi.fn();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const baseline = baselineFetchResponse(url);
      if (baseline) {
        return baseline;
      }
      return new Response(JSON.stringify({ story: createStory() }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail(onStoryUpdated);

    fireEvent.change(screen.getByLabelText("ステータス"), {
      target: { value: "Unstarted" },
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/projects/project-1/stories/1",
        expect.objectContaining({
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "Unstarted" }),
        }),
      );
    });
    await waitFor(() => {
      expect(onStoryUpdated).toHaveBeenCalled();
      const latest =
        onStoryUpdated.mock.calls[onStoryUpdated.mock.calls.length - 1]?.[0];
      expect(latest).toEqual(expect.objectContaining({ id: "story-1" }));
    });
  });

  describe("header actions", () => {
    const pullRequest = (number: number) => ({
      type: "github" as const,
      url: `https://github.com/owner/repo/pull/${number}`,
    });

    function renderHeader(
      overrides: Partial<Story> = {},
      props: {
        unavailableStatuses?: readonly Story["status"][];
        readOnly?: boolean;
      } = {},
    ) {
      const fetchMock = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          if (init?.method === "PATCH") {
            const body = JSON.parse(String(init.body)) as Partial<Story>;
            return new Response(
              JSON.stringify({
                story: { ...createStory(), ...overrides, ...body },
              }),
              { status: 200 },
            );
          }
          return (
            baselineFetchResponse(String(input)) ??
            new Response("{}", { status: 200 })
          );
        },
      );
      vi.stubGlobal("fetch", fetchMock);
      mockReadOnly.value = props.readOnly ?? false;
      function Harness() {
        const [story, setStory] = useState<Story>({
          ...createStory(),
          ...overrides,
        });
        return (
          <StoryAccordionDetail
            story={story}
            onStoryUpdated={setStory}
            unavailableStatuses={props.unavailableStatuses}
            showHeaderActions
          />
        );
      }
      render(
        <QueryClientProvider client={new QueryClient()}>
          <AuthErrorProvider>
            <ToastProvider>
              <Harness />
            </ToastProvider>
          </AuthErrorProvider>
        </QueryClientProvider>,
      );
      return { fetchMock };
    }

    const buttonNames = () =>
      ["Start", "Finish", "Deliver", "Accept", "Reject", "Restart"].filter(
        (name) => screen.queryByRole("button", { name }),
      );

    it.each([
      ["Unstarted", ["Start"]],
      ["Started", ["Finish"]],
      ["Finished", ["Deliver"]],
      ["Delivered", ["Accept", "Reject"]],
      ["Accepted", []],
      ["Rejected", ["Restart"]],
    ] as const)("offers the board's buttons when %s", (status, expected) => {
      renderHeader({ status });
      expect(buttonNames()).toEqual(expected);
    });

    it("saves the status and offers the next button", async () => {
      const { fetchMock } = renderHeader({ status: "Started" });

      fireEvent.click(screen.getByRole("button", { name: "Finish" }));

      expect(
        await screen.findByRole("button", { name: "Deliver" }),
      ).toBeTruthy();
      const patch = fetchMock.mock.calls.find(
        ([, init]) => init?.method === "PATCH",
      );
      expect(patch?.[1]?.body).toBe(JSON.stringify({ status: "Finished" }));
    });

    it("cannot be pressed while the change is being saved", async () => {
      renderHeader({ status: "Started" });

      fireEvent.click(screen.getByRole("button", { name: "Finish" }));

      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Deliver" })
          .disabled,
      ).toBe(true);
      await waitFor(() =>
        expect(
          screen.getByRole<HTMLButtonElement>("button", { name: "Deliver" })
            .disabled,
        ).toBe(false),
      );
    });

    it("keeps an unestimated story from starting and says why", () => {
      renderHeader({ status: "Unstarted", storyPoint: null });
      const start = screen.getByRole<HTMLButtonElement>("button", {
        name: "Start",
      });
      expect(start.disabled).toBe(true);
      expect(start.title).toBe(i18n.t("storyPanel.estimateRequired"));
    });

    it("cannot be pressed in a read-only project", () => {
      renderHeader({ status: "Started" }, { readOnly: true });
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Finish" })
          .disabled,
      ).toBe(true);
    });

    it("leaves out the buttons for statuses that cannot be chosen here", () => {
      renderHeader(
        { status: "Delivered", reviewUrls: [pullRequest(1)] },
        { unavailableStatuses: ["Accepted", "Rejected"] },
      );
      expect(buttonNames()).toEqual([]);
      expect(screen.getByRole("link", { name: /pull\/1/ })).toBeTruthy();
    });

    it("shows only the review links of an archived story", () => {
      renderHeader({
        status: "Started",
        archivedAt: "2026-11-03T00:00:00.000Z",
        reviewUrls: [pullRequest(1)],
      });
      expect(buttonNames()).toEqual([]);
      expect(screen.getByRole("link", { name: /pull\/1/ })).toBeTruthy();
    });

    it("lets one of several review URLs be picked", () => {
      renderHeader({ reviewUrls: [pullRequest(1), pullRequest(2)] });
      fireEvent.click(
        screen.getByRole("button", {
          name: i18n.t("reviewUrls.list", { total: 2 }),
        }),
      );
      expect(screen.getByRole("link", { name: /pull\/2/ })).toBeTruthy();
    });

    it("has no row when there is neither a button nor a review URL", () => {
      renderHeader({ status: "Accepted" });
      expect(screen.queryByTestId("story-detail-header-actions")).toBeNull();
    });
  });

  it("is left without header actions inside a story card", () => {
    renderDetail(undefined, [], {
      ...createStory(),
      reviewUrls: [
        { type: "github", url: "https://github.com/owner/repo/pull/1" },
      ],
    });
    expect(screen.queryByTestId("story-detail-header-actions")).toBeNull();
  });

  it("patches story title when title form is submitted", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const baseline = baselineFetchResponse(url);
      if (baseline) {
        return baseline;
      }
      return new Response(
        JSON.stringify({
          story: { ...createStory(), title: "Updated story title" },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: "Updated story title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/projects/project-1/stories/1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ title: "Updated story title" }),
        }),
      );
    });
  });

  it("patches story point when point select changes", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const baseline = baselineFetchResponse(url);
      if (baseline) {
        return baseline;
      }
      return new Response(
        JSON.stringify({
          story: { ...createStory(), storyPoint: 5 },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    fireEvent.change(screen.getByLabelText("ポイント"), {
      target: { value: "5" },
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/projects/project-1/stories/1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ storyPoint: 5 }),
        }),
      );
    });
  });

  it("does not show story number row in metadata", () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return baselineFetchResponse(url) ?? new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDetail();

    expect(screen.queryByText("番号")).not.toBeInTheDocument();
    expect(screen.queryByText("#1")).not.toBeInTheDocument();
  });
});

function createComment(
  id: string,
  body = "sample comment",
  actorUserId = "github|author",
): StoryTimelineCommentEntry {
  return {
    __typename: "StoryTimelineCommentEntry",
    entryType: "comment",
    id,
    storyId: "story-1",
    actorUserId,
    actorName: "author@example.com",
    agentName: null,
    actorChannel: null,
    apiKeyName: null,
    body,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}
