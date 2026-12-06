import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { i18n } from "../i18n/config";
import { createStoryMultiPanelFetchMock } from "../test/story-multi-panel/fetch-mock-builder";
import { PROJECT_ID } from "../test/story-multi-panel/fixtures";
import { renderStoryMultiPanel } from "../test/story-multi-panel/render-harness";

const usage = vi.hoisted(() => ({ readOnly: false }));

vi.mock("../contexts/project-usage-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../contexts/project-usage-context")
  >()),
  useProjectReadOnly: () => usage.readOnly,
}));

function stubStoryCreate(
  respond: () => Response | Promise<Response> = () =>
    new Response(JSON.stringify({ story: {} }), { status: 201 }),
) {
  const baseFetch = createStoryMultiPanelFetchMock();
  const posted: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (
        String(input) === `/api/projects/${PROJECT_ID}/stories` &&
        init?.method === "POST"
      ) {
        posted.push(JSON.parse(String(init.body)));
        return respond();
      }
      return baseFetch(input, init);
    }),
  );
  return posted;
}

function showAllCreatePanels() {
  localStorage.setItem(
    "tatsumaki:panel-visibility",
    JSON.stringify({
      Done: true,
      Current: true,
      Backlog: true,
      Icebox: true,
    }),
  );
}

function combineCurrentBacklog() {
  localStorage.setItem(
    "tatsumaki:current-backlog-view-mode:user-1",
    JSON.stringify({ mode: "combined" }),
  );
}

async function renderBoard() {
  renderStoryMultiPanel();
  expect(await screen.findByText("Backlog story")).toBeInTheDocument();
}

const createDialog = () =>
  screen.queryByRole("dialog", { name: "新規ストーリー作成" });

function titleField() {
  const dialog = createDialog();
  expect(dialog).toBeInTheDocument();
  return within(dialog as HTMLElement).getByLabelText("新規ストーリータイトル");
}

async function submitTitle(title: string) {
  await userEvent.type(titleField(), `${title}{Enter}`);
}

const press = (key: string) => fireEvent.keyDown(window, { key });

const SHORTCUT_DESTINATIONS = [
  ["i", "icebox", "Icebox"],
  ["b", "backlog", "Backlog"],
  ["u", "current", "Current"],
  ["c", "current", "Current"],
] as const;

describe("StoryMultiPanelScreen shortcuts", () => {
  beforeEach(() => {
    localStorage.clear();
    usage.readOnly = false;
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
  });

  it("opens shortcut help with ? and closes with Escape", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    await renderBoard();

    fireEvent.keyDown(window, { key: "?", shiftKey: true });
    expect(
      screen.getByRole("dialog", { name: "ショートカット一覧" }),
    ).toBeInTheDocument();

    press("Escape");
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "ショートカット一覧" }),
      ).not.toBeInTheDocument();
    });
  });

  it.each([
    [
      "ja",
      "ショートカット一覧",
      [
        ["i", "Icebox の新規ストーリー入力フォームを開く"],
        ["b", "Backlog の新規ストーリー入力フォームを開く"],
        ["u", "Current の新規ストーリー入力フォームを開く"],
      ],
    ],
    [
      "en",
      "Keyboard shortcuts",
      [
        ["i", "Open the new story form in Icebox"],
        ["b", "Open the new story form in Backlog"],
        ["u", "Open the new story form in Current"],
      ],
    ],
  ])("lists the panel create keys in the %s help", async (language, dialogName, items) => {
    await i18n.changeLanguage(language);
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    await renderBoard();

    fireEvent.keyDown(window, { key: "?", shiftKey: true });

    const dialog = screen.getByRole("dialog", { name: dialogName });
    for (const [key, description] of items) {
      expect(
        within(dialog).getByText(description).closest("li"),
      ).toHaveTextContent(`${description}${key}`);
    }
  });

  it("moves active selection with j/k", async () => {
    vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
    renderStoryMultiPanel();

    expect(await screen.findByText("Current story")).toBeInTheDocument();

    const currentCheckbox = screen.getByRole("checkbox", {
      name: "Current story を選択",
    }) as HTMLInputElement;
    const backlogCheckbox = screen.getByRole("checkbox", {
      name: "Backlog story を選択",
    }) as HTMLInputElement;

    press("j");
    press("j");
    await waitFor(() => {
      expect(backlogCheckbox.checked).toBe(true);
      expect(currentCheckbox.checked).toBe(false);
    });

    press("k");
    await waitFor(() => {
      expect(currentCheckbox.checked).toBe(true);
      expect(backlogCheckbox.checked).toBe(false);
    });
  });

  it.each(
    SHORTCUT_DESTINATIONS,
  )("creates from %s into %s in the split view", async (key, panel, formPanel) => {
    showAllCreatePanels();
    const posted = stubStoryCreate();
    await renderBoard();

    press(key);

    expect(titleField()).toHaveAttribute("id", `create-story-${formPanel}`);
    expect(titleField()).toHaveValue("");
    await submitTitle("from key");
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ panel });
  });

  it.each(
    SHORTCUT_DESTINATIONS,
  )("creates from %s into %s in the combined view", async (key, panel) => {
    showAllCreatePanels();
    combineCurrentBacklog();
    const posted = stubStoryCreate();
    await renderBoard();

    press(key);

    await submitTitle("from key");
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ panel });
  });

  it("does not open a form for a hidden panel", async () => {
    stubStoryCreate();
    await renderBoard();

    press("i");

    expect(createDialog()).not.toBeInTheDocument();
  });

  it("opens only the form of the selected tab on a narrow screen", async () => {
    Object.defineProperty(window, "innerWidth", {
      value: 375,
      writable: true,
      configurable: true,
    });
    stubStoryCreate();
    await renderBoard();

    press("u");
    expect(createDialog()).not.toBeInTheDocument();

    press("b");
    expect(titleField()).toHaveAttribute("id", "create-story-Backlog");
  });

  it("types the keys into the form instead of switching panels", async () => {
    showAllCreatePanels();
    stubStoryCreate();
    await renderBoard();
    press("i");

    await userEvent.type(titleField(), "ibuc");

    expect(titleField()).toHaveValue("ibuc");
    expect(titleField()).toHaveAttribute("id", "create-story-Icebox");
  });

  it("leaves the keys to the typeahead of an open menu", async () => {
    showAllCreatePanels();
    stubStoryCreate();
    await renderBoard();
    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    const menu = screen.getByRole("menu");

    for (const [key] of SHORTCUT_DESTINATIONS) {
      fireEvent.keyDown(menu, { key });
    }

    expect(createDialog()).not.toBeInTheDocument();
  });

  it("does not open a form while a modal dialog is open", async () => {
    showAllCreatePanels();
    stubStoryCreate();
    await renderBoard();
    fireEvent.keyDown(window, { key: "?", shiftKey: true });

    for (const [key] of SHORTCUT_DESTINATIONS) {
      press(key);
    }

    expect(createDialog()).not.toBeInTheDocument();
  });

  it.each([
    ["split", "b", "i"],
    ["combined", "u", "b"],
  ])("moves focus to the new form when switching panels in the %s view", async (view, from, to) => {
    showAllCreatePanels();
    if (view === "combined") combineCurrentBacklog();
    stubStoryCreate();
    await renderBoard();
    press(from);
    within(createDialog() as HTMLElement)
      .getByRole("button", { name: "キャンセル" })
      .focus();

    press(to);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(titleField()).toHaveFocus();
  });

  it("does not carry the release type into Current in the combined view", async () => {
    combineCurrentBacklog();
    const posted = stubStoryCreate();
    await renderBoard();
    press("b");
    await userEvent.selectOptions(screen.getByLabelText("種別"), "release");

    press("u");

    expect(screen.getByLabelText("種別")).toHaveValue("feature");
    await submitTitle("from key");
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ panel: "current", type: "feature" });
  });

  it("does not offer the release type in the form opened by the Current key in the combined view", async () => {
    combineCurrentBacklog();
    stubStoryCreate();
    await renderBoard();

    press("u");

    expect(
      within(screen.getByLabelText("種別")).queryByRole("option", {
        name: "リリース",
      }),
    ).not.toBeInTheDocument();
  });

  it("does not change an open draft when the project turns read-only", async () => {
    combineCurrentBacklog();
    stubStoryCreate();
    await renderBoard();
    press("b");
    await userEvent.selectOptions(screen.getByLabelText("種別"), "release");
    usage.readOnly = true;
    fireEvent.keyDown(window, { key: "?", shiftKey: true });
    fireEvent.keyDown(window, { key: "?", shiftKey: true });

    press("u");

    expect(screen.getByLabelText("種別")).toHaveValue("release");
  });

  it("refocuses the title when the shortcut is pressed for an open form", async () => {
    stubStoryCreate();
    await renderBoard();
    press("b");
    within(createDialog() as HTMLElement)
      .getByRole("button", { name: "キャンセル" })
      .focus();

    press("b");

    expect(titleField()).toHaveFocus();
  });

  it("does not open a form over archived search results", async () => {
    stubStoryCreate();
    renderStoryMultiPanel(`/projects/${PROJECT_ID}/stories?q=is%3Aarchived`);
    expect(await screen.findByText("アーカイブ済み")).toBeInTheDocument();

    for (const [key] of SHORTCUT_DESTINATIONS) {
      press(key);
    }

    expect(createDialog()).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "+ ストーリーを追加" }),
    ).toBeDisabled();
  });

  it("does not queue a form while the search has no results", async () => {
    stubStoryCreate();
    renderStoryMultiPanel(`/projects/${PROJECT_ID}/stories?q=nothing-matches`);
    const clear = await screen.findByRole("button", {
      name: "すべての条件をクリア",
    });

    press("b");
    press("c");
    await userEvent.click(clear);

    expect(await screen.findByText("Backlog story")).toBeInTheDocument();
    expect(createDialog()).not.toBeInTheDocument();
  });

  it("does not queue a form on the permission-denied screen", async () => {
    const baseFetch = createStoryMultiPanelFetchMock();
    let denied = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (denied && url.startsWith(`/api/projects/${PROJECT_ID}/stories`)) {
          return new Response(JSON.stringify({ error: "forbidden" }), {
            status: 403,
          });
        }
        return baseFetch(input, init);
      }),
    );
    renderStoryMultiPanel();
    const retry = await screen.findByRole("button", { name: /再試行/ });

    press("b");
    denied = false;
    await userEvent.click(retry);

    expect(
      (await screen.findAllByRole("button", { name: "+ ストーリーを追加" }))
        .length,
    ).toBeGreaterThan(0);
    expect(createDialog()).not.toBeInTheDocument();
  });

  it("does not open a form in a read-only project", async () => {
    usage.readOnly = true;
    showAllCreatePanels();
    stubStoryCreate();
    await renderBoard();

    for (const [key] of SHORTCUT_DESTINATIONS) {
      press(key);
      expect(createDialog()).not.toBeInTheDocument();
    }
  });

  it("keeps the submitting form while a story is being created", async () => {
    showAllCreatePanels();
    const posted = stubStoryCreate(() => new Promise<Response>(() => {}));
    await renderBoard();
    press("b");
    await submitTitle("pending");
    await waitFor(() => expect(posted).toHaveLength(1));

    for (const key of ["i", "u", "c"]) {
      press(key);
    }

    expect(titleField()).toHaveAttribute("id", "create-story-Backlog");
  });

  it("adds no create shortcut for Done", async () => {
    localStorage.setItem(
      "tatsumaki:panel-visibility",
      JSON.stringify({
        Done: true,
        Current: false,
        Backlog: false,
        Icebox: false,
      }),
    );
    stubStoryCreate();
    renderStoryMultiPanel();
    expect(await screen.findByText("Done story")).toBeInTheDocument();

    for (const key of ["i", "b", "u", "d"]) {
      press(key);
    }

    expect(createDialog()).not.toBeInTheDocument();
  });
});
