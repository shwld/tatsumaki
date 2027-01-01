import userEvent from "@testing-library/user-event";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryMultiPanelFetchMock } from "../test/story-multi-panel/fetch-mock-builder";
import {
  BASE_ITERATIONS,
  BASE_STORIES,
  CURRENT_ITERATION_ID,
  PROJECT_ID,
} from "../test/story-multi-panel/fixtures";
import { resetStatusSaveWarning } from "../lib/status-save-queue";
import { renderStoryMultiPanel } from "../test/story-multi-panel/render-harness";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { StoryMultiPanelScreen } from "./story-multi-panel-screen";

vi.mock("../components/story-accordion-detail", () => {
  return {
    StoryAccordionDetail: ({ story }: { story: { id: string } }) => (
      <div data-testid={`story-detail-${story.id}`}>detail</div>
    ),
  };
});

describe("StoryMultiPanelScreen UI contracts", () => {
  beforeEach(() => {
    localStorage.clear();
    void i18n.changeLanguage("ja");
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    Object.defineProperty(window, "innerWidth", {
      value: 1024,
      writable: true,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
  });

  it("shows a board skeleton until the delayed board arrives", async () => {
    const baseFetch = createStoryMultiPanelFetchMock({
      stories: BASE_STORIES,
    });
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        await delayed;
        return baseFetch(input, init);
      }),
    );
    renderStoryMultiPanel();

    expect(
      await screen.findByText("ストーリーを読み込み中..."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("panel-container")).not.toBeInTheDocument();

    await act(async () => release());

    expect(await screen.findByTestId("panel-container")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId("skeleton-shape")).not.toBeInTheDocument(),
    );
  });

  function stubStatusPatches(
    respond: (status: string, count: number) => Promise<Response> | Response,
    stories = [BASE_STORIES[1]!],
  ) {
    const baseFetch = createStoryMultiPanelFetchMock({ stories });
    const statuses: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (
          url ===
            `/api/projects/${PROJECT_ID}/iterations/${CURRENT_ITERATION_ID}/stories` &&
          init?.method === "POST"
        ) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (
          url.startsWith(`/api/projects/${PROJECT_ID}/stories/`) &&
          init?.method === "PATCH"
        ) {
          const { status } = JSON.parse(String(init.body)) as {
            status: string;
          };
          statuses.push(status);
          return respond(status, statuses.length);
        }
        return baseFetch(input, init);
      }),
    );
    return statuses;
  }

  function deferredStatusPatches(stories = [BASE_STORIES[1]!]) {
    const pending: Array<(response: Response) => void> = [];
    const statuses = stubStatusPatches(
      () =>
        new Promise<Response>((resolve) => {
          pending.push(resolve);
        }),
      stories,
    );
    const respond = async (
      status: string,
      httpStatus = 200,
      story = BASE_STORIES[1]!,
    ) =>
      act(async () => {
        pending.shift()!(
          new Response(
            JSON.stringify(
              httpStatus === 200
                ? { story: { ...story, status } }
                : { error: "Failed" },
            ),
            { status: httpStatus },
          ),
        );
      });
    return { statuses, respond };
  }

  // Flushes microtasks only, so a send delayed by a timer would not show up.
  const click = async (name: string) => {
    fireEvent.click(await screen.findByRole("button", { name }));
    await act(async () => {});
  };

  const panelRequests = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(([input]) =>
        String(input).startsWith(`/api/projects/${PROJECT_ID}/stories?`),
      ).length;

  // Lets an answered save reach its success handler.
  const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

  const statusToasts = () =>
    screen
      .queryAllByRole("status")
      .map((element) => element.textContent ?? "")
      .filter((text) => text.includes("Current story"));

  it("sends the first operation at once and saves only the final state", async () => {
    const { statuses, respond } = deferredStatusPatches();
    renderStoryMultiPanel();

    await click("Finish");
    expect(statuses).toEqual(["Finished"]);
    await click("Deliver");
    await click("Accept");
    expect(statuses).toEqual(["Finished"]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Accept" })).toBeNull(),
    );

    await respond("Finished");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Accepted"]));
    expect(statusToasts()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();

    await respond("Accepted");
    await settle();
    expect(statusToasts()).toEqual([]);
  });

  it("saves a status without reloading the lists or closing the story", async () => {
    const { respond } = deferredStatusPatches();
    renderStoryMultiPanel();
    const finish = await screen.findByRole("button", { name: "Finish" });
    const toggle = finish
      .closest("li")!
      .querySelector<HTMLElement>('[aria-expanded="false"]')!;
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle).toHaveAttribute("aria-expanded", "true"),
    );
    const requestsBefore = panelRequests();

    await click("Finish");
    await respond("Finished");

    await screen.findByRole("button", { name: "Deliver" });
    expect(panelRequests()).toBe(requestsBefore);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toBeInTheDocument();
  });

  it("treats an operation after a finished save as a new send", async () => {
    const { statuses, respond } = deferredStatusPatches();
    renderStoryMultiPanel();

    await click("Finish");
    await respond("Finished");
    await settle();
    expect(statusToasts()).toEqual([]);

    await click("Deliver");
    expect(statuses).toEqual(["Finished", "Delivered"]);
    await respond("Delivered");
    await settle();
    expect(statusToasts()).toEqual([]);
  });

  it("drops later operations after a failure and retries the failed one", async () => {
    const { statuses, respond } = deferredStatusPatches();
    renderStoryMultiPanel();

    await click("Finish");
    await click("Deliver");
    const requestsBeforeFailure = panelRequests();
    await respond("Finished", 500);
    await screen.findByRole("button", { name: "再試行" });
    expect(
      screen.getByText("ステータスの更新に失敗しました。再度お試しください。"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(panelRequests()).toBeGreaterThan(requestsBeforeFailure),
    );
    expect(statuses).toEqual(["Finished"]);

    await click("再試行");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Finished"]));
  });

  it("does not make one story wait for another", async () => {
    const { statuses } = deferredStatusPatches([
      BASE_STORIES[0]!,
      BASE_STORIES[1]!,
    ]);
    renderStoryMultiPanel();

    await click("Finish");
    await click("Start");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Started"]));
  });

  it("resyncs after a failure only once other stories are saved", async () => {
    const { statuses, respond } = deferredStatusPatches([
      BASE_STORIES[0]!,
      BASE_STORIES[1]!,
    ]);
    renderStoryMultiPanel();

    await click("Finish");
    await click("Start");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Started"]));
    const requestsBeforeFailure = panelRequests();
    await respond("Finished", 500);
    await screen.findByRole("button", { name: "再試行" });
    expect(panelRequests()).toBe(requestsBeforeFailure);

    await respond("Started", 200, BASE_STORIES[0]!);
    await waitFor(() =>
      expect(panelRequests()).toBeGreaterThan(requestsBeforeFailure),
    );
  });

  it("sends an unsent operation after the screen is left", async () => {
    const { statuses, respond } = deferredStatusPatches();
    const view = renderStoryMultiPanel();

    await click("Finish");
    await click("Deliver");
    view.unmount();
    await respond("Finished");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Delivered"]));
  });

  const leavingIsBlocked = () =>
    !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("marks a story as saving and warns before the page is left", async () => {
    resetStatusSaveWarning();
    const { respond } = deferredStatusPatches();
    renderStoryMultiPanel();
    await screen.findByRole("button", { name: "Finish" });
    expect(leavingIsBlocked()).toBe(false);
    expect(screen.queryByText("保存中")).toBeNull();

    await click("Finish");
    expect(screen.getByText("保存中")).toBeInTheDocument();
    expect(leavingIsBlocked()).toBe(true);

    await respond("Finished");
    await settle();
    expect(screen.queryByText("保存中")).toBeNull();
    expect(leavingIsBlocked()).toBe(false);
  });

  it("keeps the unsaved status on a board that is opened again", async () => {
    const { statuses, respond } = deferredStatusPatches();
    const view = renderStoryMultiPanel();
    await click("Finish");
    view.unmount();

    // The server still has the old status while the save is in flight.
    view.reopen();
    await screen.findByRole("button", { name: "Deliver" });
    expect(screen.getByText("保存中")).toBeInTheDocument();

    // A later operation waits for the save the earlier board started.
    await click("Deliver");
    expect(statuses).toEqual(["Finished"]);
    const requestsBefore = panelRequests();
    await respond("Finished");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Delivered"]));
    await respond("Delivered");
    await waitFor(() =>
      expect(panelRequests()).toBeGreaterThan(requestsBefore),
    );
    expect(screen.queryByText("保存中")).toBeNull();
  });

  it("does not add a story being saved to a board filtered without it", async () => {
    const { statuses, respond } = deferredStatusPatches();
    const view = renderStoryMultiPanel();
    await click("Finish");
    await click("Deliver");
    view.unmount();

    view.reopen(`/projects/${PROJECT_ID}/stories?q=unrelated`);
    await waitFor(() => expect(panelRequests()).toBeGreaterThan(0));
    await settle();
    await respond("Finished");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Delivered"]));
    await settle();
    expect(screen.queryByText("Current story")).toBeNull();
    await respond("Delivered");
    await settle();
    expect(screen.queryByText("Current story")).toBeNull();
  });

  it("keeps the filter when a save that failed after leaving is retried", async () => {
    const { statuses, respond } = deferredStatusPatches();
    const view = renderStoryMultiPanel();
    await click("Finish");
    view.unmount();

    view.reopen(`/projects/${PROJECT_ID}/stories?q=unrelated`);
    await waitFor(() => expect(panelRequests()).toBeGreaterThan(0));
    await settle();
    await respond("Finished", 500);
    await click("再試行");
    await waitFor(() => expect(statuses).toEqual(["Finished", "Finished"]));
    expect(screen.queryByText("Current story")).toBeNull();
    await respond("Finished");
    await settle();
    expect(screen.queryByText("Current story")).toBeNull();
  });

  it("starts a touch drag only after a finger rests on the handle", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();
    const handle = await screen.findByRole("button", {
      name: "Reorder Current story",
    });
    // Without this the browser takes the finger for a scroll.
    expect(handle).toHaveClass("touch-none");

    fireEvent.touchStart(handle, { touches: [{ clientX: 0, clientY: 0 }] });
    expect(handle).not.toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(handle).toHaveAttribute("aria-pressed", "true"));
    fireEvent.touchEnd(handle);
  });

  it("starts a mouse drag as soon as the handle is pressed", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();
    const handle = await screen.findByRole("button", {
      name: "Reorder Current story",
    });

    fireEvent.mouseDown(handle);
    await waitFor(() => expect(handle).toHaveAttribute("aria-pressed", "true"));
    fireEvent.mouseUp(handle);
  });

  it("shows Current/Backlog by default and keeps Done/Icebox hidden", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    expect(screen.getByTestId("panel-toggle-Current")).toBeChecked();
    expect(screen.getByTestId("panel-toggle-Backlog")).toBeChecked();
    expect(screen.getByTestId("panel-toggle-Done")).not.toBeChecked();
    expect(screen.getByTestId("panel-toggle-Icebox")).not.toBeChecked();
  });

  it("translates every visible inline create field without closing the form", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "ストーリーを追加" })[0],
    ).toHaveTextContent("+ 追加");
    await userEvent.click(
      screen.getAllByRole("button", { name: "ストーリーを追加" })[0]!,
    );

    expect(
      screen.getByRole("dialog", { name: "新規ストーリー作成" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "種別" })).toHaveValue(
      "feature",
    );
    expect(screen.getByRole("option", { name: "機能" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "バグ" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "作業" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("タイトルを入力")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "キャンセル" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "作成" }));
    expect(screen.getByRole("alert")).toHaveTextContent("タイトルは必須です");

    await i18n.changeLanguage("en");

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "Create story" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue(
      "feature",
    );
    expect(screen.getByRole("option", { name: "Feature" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Bug" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Chore" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Enter a title")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Title is required");
  });

  it("renders list headers and reachable list controls in English", async () => {
    await i18n.changeLanguage("en");
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    expect(screen.getAllByText(/^Start: /).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^開始:/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId("advanced-search-toggle"));
    expect(
      screen.getByPlaceholderText(
        "Search titles and descriptions (is:archived for archived)...",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Type:")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "?", shiftKey: true });
    expect(
      screen.getByRole("dialog", { name: "Keyboard shortcuts" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("applies the current sprint utilization to the Backlog capacity only once", async () => {
    const stories = [1, 2, 3].map((number) => ({
      ...BASE_STORIES[0]!,
      id: `story-${number}`,
      storyNumber: number,
      title: `Backlog story ${number}`,
      storyPoint: 5,
      position: number,
    }));
    vi.stubGlobal(
      "fetch",
      createStoryMultiPanelFetchMock({
        stories,
        iterations: [
          {
            ...BASE_ITERATIONS[0]!,
            id: CURRENT_ITERATION_ID,
            iterationNumber: 1,
            effectiveSprintUtilizationPercent: 50,
          },
        ],
        velocity: 20,
      }),
    );
    renderStoryMultiPanel();

    const panel = await screen.findByTestId("panel-Backlog");
    await within(panel).findByText("Backlog story 3");
    const groupPoints = within(panel)
      .getAllByRole("button", { name: /\d+ pt$/ })
      .map((header) => header.textContent?.match(/(\d+) pt$/)?.[1]);
    expect(groupPoints).toEqual(["10", "5"]);
  });

  it("enables Done panel from actions menu", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    fireEvent.click(screen.getByTestId("panel-toggle-Done"));

    expect(await screen.findByText("Done story")).toBeInTheDocument();
  });

  it("does not offer story creation on the Done panel and opens only one create form", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    fireEvent.click(screen.getByTestId("panel-toggle-Done"));
    expect(await screen.findByText("Done story")).toBeInTheDocument();

    const doneHeader = screen.getByTestId("panel-Done");
    expect(
      within(doneHeader).queryByRole("button", { name: "ストーリーを追加" }),
    ).not.toBeInTheDocument();

    const addButtons = screen.getAllByRole("button", {
      name: "ストーリーを追加",
    });
    await userEvent.click(addButtons[addButtons.length - 1]!);
    expect(
      screen.getAllByRole("dialog", { name: "新規ストーリー作成" }),
    ).toHaveLength(1);
  });

  it("uses hamburger menu on small screens with accessible expanded state", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    Object.defineProperty(window, "innerWidth", {
      value: 500,
      writable: true,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    const toggle = screen.getByTestId("mobile-sub-header-menu-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("mobile-sub-header-menu")).toBeNull();

    await userEvent.click(toggle);
    expect(screen.getByTestId("mobile-sub-header-menu")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await userEvent.click(
      screen.getByRole("menuitem", { name: "高度な検索を開く" }),
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId("mobile-sub-header-menu"),
      ).not.toBeInTheDocument();
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it.each([
    { layout: "wide", width: 1280, toggle: "panel-actions-toggle" },
    { layout: "narrow", width: 500, toggle: "mobile-sub-header-menu-toggle" },
  ])("translates the $layout panel menu while it stays open", async ({
    width,
    toggle,
  }) => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    Object.defineProperty(window, "innerWidth", {
      value: width,
      writable: true,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    await userEvent.click(screen.getByTestId(toggle));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("パネル")).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", {
        name: "Current と Backlog を結合",
      }),
    ).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    expect(within(menu).getByText("Panels")).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", {
        name: "Combine current & backlog",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(menu).getByRole("menuitem", {
        name: "Combine current & backlog",
      }),
    );
    expect(
      await screen.findByTestId("panel-CurrentBacklogCombined"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId(toggle));
    expect(
      screen.getByRole("menuitem", { name: "Split current & backlog" }),
    ).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("ja");
    });
    expect(
      screen.getByRole("menuitem", { name: "Current と Backlog を分割" }),
    ).toBeInTheDocument();
  });

  it("toggles Current/Backlog combined mode and persists it", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Current と Backlog を結合" }),
    );

    expect(
      await screen.findByTestId("panel-CurrentBacklogCombined"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("panel-Current")).not.toBeInTheDocument();
    expect(screen.queryByTestId("panel-Backlog")).not.toBeInTheDocument();

    const stored = JSON.parse(
      localStorage.getItem("tatsumaki:current-backlog-view-mode:user-1") ??
        "{}",
    );
    expect(stored.mode).toBe("combined");
  });

  it("never renders split panels first when combined mode is persisted for the user", async () => {
    localStorage.setItem(
      "tatsumaki:current-backlog-view-mode:user-1",
      JSON.stringify({ mode: "combined" }),
    );
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    const rendered: string[] = [];
    const observer = new MutationObserver(() => {
      if (screen.queryByTestId("panel-Current")) rendered.push("Current");
    });
    observer.observe(document.body, { childList: true, subtree: true });
    renderStoryMultiPanel();

    expect(
      await screen.findByTestId("panel-CurrentBacklogCombined"),
    ).toBeInTheDocument();
    observer.disconnect();
    expect(rendered).toEqual([]);
  });

  const stubStoryCreate = (
    respond: () => Response | Promise<Response> = () =>
      new Response(JSON.stringify({ story: {} }), { status: 201 }),
  ) => {
    const baseFetch = createStoryMultiPanelFetchMock();
    const posted: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const rawUrl =
          input instanceof Request
            ? input.url.replace(/^https?:\/\/[^/]+/, "")
            : String(input);
        const parsed = new URL(rawUrl, "http://localhost");
        if (
          parsed.pathname === `/api/projects/${PROJECT_ID}/stories` &&
          (init?.method ?? "GET").toUpperCase() === "POST"
        ) {
          posted.push(JSON.parse(String(init?.body)));
          return respond();
        }
        return baseFetch(input);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    return { posted, fetchMock };
  };

  const openAddStory = async (panel: string) => {
    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByTestId(`panel-${panel}`)).getByRole("button", {
        name: "ストーリーを追加",
      }),
    );
  };

  const selectType = (type: string) =>
    userEvent.selectOptions(screen.getByLabelText("種別"), type);

  const setReleaseDate = (value: string) =>
    fireEvent.change(screen.getByLabelText("リリース予定日"), {
      target: { value },
    });

  it("creates a release marker with and without a planned date from Add Story", async () => {
    const { posted, fetchMock } = stubStoryCreate();
    renderStoryMultiPanel();
    await openAddStory("Backlog");
    const backlogRequests = () =>
      fetchMock.mock.calls.filter(([input]) =>
        String(input).includes("iterationDateScope=future"),
      ).length;
    const requestsBefore = backlogRequests();

    await selectType("release");
    await userEvent.type(screen.getByLabelText("新規リリース名"), "v1.0");
    setReleaseDate("2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "作成" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      title: "v1.0",
      panel: "backlog",
      status: "Unstarted",
      type: "release",
      releaseDate: "2026-12-01",
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "新規ストーリー作成" }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(backlogRequests()).toBeGreaterThan(requestsBefore),
    );

    await openAddStory("Backlog");
    expect(screen.getByLabelText("種別")).toHaveValue("feature");
    await selectType("release");
    expect(screen.getByLabelText("リリース予定日")).toHaveValue("");
    await userEvent.type(
      screen.getByLabelText("新規リリース名"),
      "v2.0{Enter}",
    );
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      type: "release",
      title: "v2.0",
      releaseDate: null,
    });
  });

  it("creates in Current while the project has no iteration yet", async () => {
    const baseFetch = createStoryMultiPanelFetchMock({ iterations: [] });
    let posted = false;
    let iterationRequestsAfterPost = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        if (init?.method === "POST") {
          posted = true;
          return new Response(
            JSON.stringify({
              story: {
                ...BASE_STORIES[0]!,
                id: "created",
                title: "First story",
                iterationId: CURRENT_ITERATION_ID,
              },
            }),
            { status: 201 },
          );
        }
        if (posted && String(input).endsWith("/iterations")) {
          iterationRequestsAfterPost += 1;
        }
        return baseFetch(input);
      }),
    );
    renderStoryMultiPanel();
    await openAddStory("Current");

    await userEvent.type(
      screen.getByLabelText("新規ストーリータイトル"),
      "First story{Enter}",
    );

    await waitFor(() => expect(iterationRequestsAfterPost).toBe(1));
  });

  it("sends a release from the combined panel to Backlog", async () => {
    localStorage.setItem(
      "tatsumaki:current-backlog-view-mode:user-1",
      JSON.stringify({ mode: "combined" }),
    );
    const { posted } = stubStoryCreate();
    renderStoryMultiPanel();
    await openAddStory("CurrentBacklogCombined");

    await selectType("release");
    await userEvent.type(screen.getByLabelText("新規リリース名"), "v1.0");
    await userEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ type: "release", panel: "backlog" });
  });

  it("keeps the name across type changes and omits the release date for other types", async () => {
    const { posted } = stubStoryCreate();
    renderStoryMultiPanel();
    expect(
      screen.queryByRole("button", { name: "+ リリースマーカー" }),
    ).not.toBeInTheDocument();
    await openAddStory("Backlog");

    await userEvent.type(screen.getByLabelText("新規ストーリータイトル"), "v1");
    expect(screen.queryByLabelText("リリース予定日")).not.toBeInTheDocument();
    await selectType("release");
    expect(screen.getByLabelText("新規リリース名")).toHaveValue("v1");
    setReleaseDate("2026-12-01");
    await selectType("bug");
    expect(screen.getByLabelText("新規ストーリータイトル")).toHaveValue("v1");
    expect(screen.queryByLabelText("リリース予定日")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      title: "v1",
      panel: "backlog",
      status: "Unstarted",
      type: "bug",
    });
  });

  it("offers release only on the Backlog form", async () => {
    const { posted } = stubStoryCreate();
    renderStoryMultiPanel();
    await openAddStory("Backlog");
    await selectType("release");
    await userEvent.type(screen.getByLabelText("新規リリース名"), "v1");

    await openAddStory("Current");

    expect(screen.getByLabelText("種別")).toHaveValue("feature");
    expect(
      screen.queryByRole("option", { name: "リリース" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "作成" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      title: "v1",
      panel: "current",
      status: "Unstarted",
      type: "feature",
    });
  });

  it("requires a release name and discards the draft on cancel", async () => {
    const { posted } = stubStoryCreate();
    renderStoryMultiPanel();
    await openAddStory("Backlog");
    await selectType("release");
    await userEvent.click(screen.getByRole("button", { name: "作成" }));

    expect(screen.getByRole("alert")).toHaveTextContent("名前は必須です");
    expect(screen.getByLabelText("新規リリース名")).toHaveAccessibleDescription(
      "名前は必須です",
    );
    setReleaseDate("2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    await openAddStory("Backlog");
    await selectType("release");
    expect(screen.getByLabelText("リリース予定日")).toHaveValue("");
    expect(posted).toHaveLength(0);
  });

  it("submits a release once and stays open while saving, then shows the save error", async () => {
    let resolve!: (response: Response) => void;
    const { posted } = stubStoryCreate(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    );
    renderStoryMultiPanel();
    await openAddStory("Backlog");
    await selectType("release");
    const name = screen.getByLabelText("新規リリース名");
    await userEvent.type(name, "v1.0{Enter}{Enter}");

    expect(posted).toHaveLength(1);
    expect(screen.getByRole("button", { name: "作成中..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "キャンセル" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    const currentAddStory = within(
      screen.getByTestId("panel-Current"),
    ).getByRole("button", { name: "ストーリーを追加" });
    expect(currentAddStory).toBeDisabled();
    await userEvent.click(screen.getByTestId("panel-Backlog"));
    await userEvent.keyboard("c");
    const backlogAddStory = within(
      screen.getByTestId("panel-Backlog"),
    ).getByRole("button", { name: "ストーリーを追加" });
    const dialog = screen.getByRole("dialog", { name: "新規ストーリー作成" });
    expect(backlogAddStory).toHaveAttribute("aria-controls", dialog.id);
    expect(backlogAddStory).toHaveAttribute("aria-expanded", "true");

    await act(async () => {
      resolve(
        new Response(
          JSON.stringify({ error: "releaseDate must be an existing date" }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
      );
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "releaseDate must be an existing date",
    );
    expect(name).toHaveValue("v1.0");
    expect(screen.getByText("Backlog story")).toBeInTheDocument();
  });

  it("does not auto-select a story after inline create", async () => {
    const baseFetch = createStoryMultiPanelFetchMock();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const rawUrl =
          input instanceof Request
            ? input.url.replace(/^https?:\/\/[^/]+/, "")
            : String(input);
        const parsed = new URL(rawUrl, "http://localhost");
        if (
          parsed.pathname === `/api/projects/${PROJECT_ID}/stories` &&
          (init?.method ?? "GET").toUpperCase() === "POST"
        ) {
          return new Response(
            JSON.stringify({
              story: {
                __typename: "Story",
                id: "story-created",
                storyNumber: 99,
                projectId: PROJECT_ID,
                title: "Created story",
                description: "",
                type: "feature",
                status: "Unstarted",
                statusChangedAt: "2026-01-01T00:00:00.000Z",
                storyPoint: null,
                labels: [],
                iterationId: null,
                isIcebox: false,
                ownerIds: [],
                requesterId: null,
                releaseDate: null,
                position: 1,
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-01-01T00:00:00.000Z",
                blockingStories: [],
                blockedStories: [],
              },
            }),
            { status: 201, headers: { "content-type": "application/json" } },
          );
        }
        return baseFetch(input);
      }),
    );
    renderStoryMultiPanel();

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    await userEvent.click(
      screen.getAllByRole("button", { name: "ストーリーを追加" })[0]!,
    );
    await userEvent.type(
      screen.getByPlaceholderText("タイトルを入力"),
      "Created story",
    );
    await userEvent.click(screen.getByRole("button", { name: "作成" }));

    expect(await screen.findByText("Created story")).toBeInTheDocument();
    expect(screen.queryByText("1件を選択中")).not.toBeInTheDocument();
  });

  it("renders fixed poker panel without Story Focus when poker query is present", async () => {
    const baseFetch = createStoryMultiPanelFetchMock();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const rawUrl =
          input instanceof Request
            ? input.url.replace(/^https?:\/\/[^/]+/, "")
            : String(input);
        const method = (
          input instanceof Request ? input.method : (init?.method ?? "GET")
        ).toUpperCase();
        if (
          rawUrl ===
            `/api/projects/${PROJECT_ID}/planning-poker/sessions/active` &&
          method === "GET"
        ) {
          return new Response(
            JSON.stringify({
              session: {
                id: "session-1",
                projectId: PROJECT_ID,
                storyId: "story-started",
                storyTitle: "Current story",
                status: "Open",
                consensusPoint: null,
                createdBy: "user-1",
                revealedAt: null,
                closedAt: null,
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-01-01T00:00:00.000Z",
                totalVotes: 0,
                myVotePoint: null,
                votes: [],
                participants: [{ userId: "user-1", connected: true }],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return baseFetch(input, init);
      }),
    );
    renderStoryMultiPanel(
      `/projects/${PROJECT_ID}/stories?poker=story-started`,
    );

    expect(
      (await screen.findAllByText("Planning Poker")).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Story Focus")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Collapse" }),
    ).toBeInTheDocument();
  });

  it("hides poker panel when active session does not exist", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel(
      `/projects/${PROJECT_ID}/stories?poker=story-started`,
    );

    await waitFor(() => {
      expect(screen.queryByText("Planning Poker")).toBeNull();
    });
  });

  it("stays on multi-panel route when hash points to a loaded story number", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity },
        mutations: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/projects/${PROJECT_ID}/stories#2`]}>
          <AuthErrorProvider>
            <ToastProvider>
              <Routes>
                <Route
                  path="/projects/:projectId/stories"
                  element={<StoryMultiPanelScreen />}
                />
                <Route
                  path="/projects/:projectId/stories/:storyNumber"
                  element={<div data-testid="story-detail-route">detail</div>}
                />
              </Routes>
            </ToastProvider>
          </AuthErrorProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Current story")).toBeInTheDocument();
    expect(screen.queryByTestId("story-detail-route")).toBeNull();
    expect(
      await screen.findByTestId("story-detail-story-started"),
    ).toBeInTheDocument();
  });

  it("navigates to story detail route when hash target is not in panel stories", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity },
        mutations: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/projects/${PROJECT_ID}/stories#9999`]}>
          <AuthErrorProvider>
            <ToastProvider>
              <Routes>
                <Route
                  path="/projects/:projectId/stories"
                  element={<StoryMultiPanelScreen />}
                />
                <Route
                  path="/projects/:projectId/stories/:storyNumber"
                  element={<div data-testid="story-detail-route">detail</div>}
                />
              </Routes>
            </ToastProvider>
          </AuthErrorProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("story-detail-route")).toBeInTheDocument();
  });

  it("closes poker panel after confirmation", async () => {
    const baseFetch = createStoryMultiPanelFetchMock();
    const fetchMock = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const rawUrl =
          input instanceof Request
            ? input.url.replace(/^https?:\/\/[^/]+/, "")
            : String(input);
        const method = (
          input instanceof Request ? input.method : (init?.method ?? "GET")
        ).toUpperCase();
        if (
          rawUrl ===
            `/api/projects/${PROJECT_ID}/planning-poker/sessions/active` &&
          method === "GET"
        ) {
          return new Response(
            JSON.stringify({
              session: {
                id: "session-1",
                projectId: PROJECT_ID,
                storyId: "story-started",
                storyTitle: "Current story",
                status: "Open",
                consensusPoint: null,
                createdBy: "user-1",
                revealedAt: null,
                closedAt: null,
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-01-01T00:00:00.000Z",
                totalVotes: 0,
                myVotePoint: null,
                votes: [],
                participants: [{ userId: "user-1", connected: true }],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (
          rawUrl ===
            `/api/projects/${PROJECT_ID}/planning-poker/sessions/session-1/close` &&
          method === "POST"
        ) {
          return new Response(JSON.stringify({ session: null }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return baseFetch(input, init);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderStoryMultiPanel(
      `/projects/${PROJECT_ID}/stories?poker=story-started`,
    );

    expect(await screen.findAllByText("Planning Poker")).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(confirmSpy).toHaveBeenCalled();
    expect(
      fetchMock.mock.calls.some(([input, init]) => {
        const rawUrl =
          input instanceof Request
            ? input.url.replace(/^https?:\/\/[^/]+/, "")
            : String(input);
        const method = (
          input instanceof Request ? input.method : (init?.method ?? "GET")
        ).toUpperCase();
        return (
          rawUrl ===
            `/api/projects/${PROJECT_ID}/planning-poker/sessions/session-1/close` &&
          method === "POST"
        );
      }),
    ).toBe(true);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Collapse" })).toBeNull();
    });
  });

  it("sets highest point on reveal tie and shows participant avatars", async () => {
    const baseFetch = createStoryMultiPanelFetchMock();
    const fetchMock = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const rawUrl =
          input instanceof Request
            ? input.url.replace(/^https?:\/\/[^/]+/, "")
            : String(input);
        const method = (
          input instanceof Request ? input.method : (init?.method ?? "GET")
        ).toUpperCase();
        if (
          rawUrl ===
            `/api/projects/${PROJECT_ID}/planning-poker/sessions/active` &&
          method === "GET"
        ) {
          return new Response(
            JSON.stringify({
              session: {
                id: "session-1",
                projectId: PROJECT_ID,
                storyId: "story-started",
                storyTitle: "Current story",
                status: "Open",
                consensusPoint: null,
                createdBy: "user-1",
                revealedAt: null,
                closedAt: null,
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-01-01T00:00:00.000Z",
                totalVotes: 4,
                myVotePoint: null,
                votes: [
                  {
                    userId: "user-1",
                    point: null,
                    revealed: false,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                  },
                  {
                    userId: "user-2",
                    point: null,
                    revealed: false,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                  },
                ],
                participants: [
                  { userId: "user-1", connected: true },
                  { userId: "user-2", connected: true },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (
          rawUrl === `/api/projects/${PROJECT_ID}/members` &&
          method === "GET"
        ) {
          return new Response(
            JSON.stringify({
              members: [
                {
                  userId: "user-1",
                  role: "owner",
                  displayName: "Claude",
                  avatarUrl: null,
                  gravatarUrl: null,
                },
                {
                  userId: "user-2",
                  role: "member",
                  displayName: "shwld",
                  avatarUrl: null,
                  gravatarUrl: null,
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (
          rawUrl ===
            `/api/projects/${PROJECT_ID}/planning-poker/sessions/session-1/reveal` &&
          method === "POST"
        ) {
          return new Response(
            JSON.stringify({
              session: {
                id: "session-1",
                projectId: PROJECT_ID,
                storyId: "story-started",
                storyTitle: "Current story",
                status: "Revealed",
                consensusPoint: null,
                createdBy: "user-1",
                revealedAt: "2026-01-01T00:00:00.000Z",
                closedAt: null,
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-01-01T00:00:00.000Z",
                totalVotes: 4,
                myVotePoint: 3,
                votes: [
                  {
                    userId: "user-1",
                    point: 3,
                    revealed: true,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                  },
                  {
                    userId: "user-2",
                    point: 5,
                    revealed: true,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                  },
                  {
                    userId: "user-3",
                    point: 3,
                    revealed: true,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                  },
                  {
                    userId: "user-4",
                    point: 5,
                    revealed: true,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                  },
                ],
                participants: [
                  { userId: "user-1", connected: true },
                  { userId: "user-2", connected: true },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return baseFetch(input, init);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    renderStoryMultiPanel(
      `/projects/${PROJECT_ID}/stories?poker=story-started`,
    );

    expect(await screen.findByLabelText("Claude")).toBeInTheDocument();
    expect(await screen.findByLabelText("shwld")).toBeInTheDocument();

    await userEvent.click(
      await screen.findByRole("button", { name: "Reveal" }),
    );
    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveValue("5");
    });
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revealed" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
  });
});
