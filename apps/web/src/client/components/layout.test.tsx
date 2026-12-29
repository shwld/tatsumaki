import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { Layout } from "./layout";
import { i18n, LANGUAGE_STORAGE_KEY } from "../i18n/config";

describe("Layout", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch");
    void i18n.changeLanguage("ja");
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders an icon home link and children", () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(null), { status: 401 }),
    );

    render(
      <MemoryRouter>
        <Layout>
          <p>content</p>
        </Layout>
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "tatsumaki" })).toHaveAttribute(
      "href",
      "/projects",
    );
    expect(screen.queryByText("tatsumaki")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "エージェント" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("displays user info when authenticated", async () => {
    const user = {
      id: "u1",
      email: "test@example.com",
      displayName: "Taro",
    };
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(user), { status: 200 }),
    );

    render(
      <MemoryRouter>
        <Layout>
          <p>main</p>
        </Layout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "ユーザーメニュー" }),
      ).toBeInTheDocument();
    });

    const trigger = screen.getByRole("button", { name: "ユーザーメニュー" });
    await userEvent.click(trigger);
    expect(await screen.findByText("テーマ")).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "インストール" }),
    ).toHaveAttribute("href", "/install");
    expect(
      screen.getByRole("menuitem", { name: "ログアウト" }),
    ).toHaveAttribute("href", "/cdn-cgi/access/logout");
  });

  it("hides user section when not authenticated", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 401 }));

    render(
      <MemoryRouter>
        <Layout>
          <p>main</p>
        </Layout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "ユーザーメニュー" }),
      ).not.toBeInTheDocument();
    });
  });

  it("opens notification panel and lists notifications", async () => {
    const user = {
      id: "u1",
      email: "test@example.com",
      displayName: "Taro",
    };

    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify(user), { status: 200 });
      }
      if (url.includes("/api/auth/me/notifications?")) {
        return new Response(
          JSON.stringify({
            notifications: [
              {
                __typename: "Notification",
                id: "activity:1",
                projectId: "p1",
                kind: "status_changed",
                storyId: "story-1",
                storyTitle: "通知対象ストーリー",
                invitationId: null,
                actorUserId: "u2",
                actorName: "Hanako",
                createdAt: "2026-04-25T09:00:00.000Z",
                message: "Started -> Finished",
                readAt: null,
              },
            ],
            page: {
              nextCursor: null,
              hasNext: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url === "/api/auth/me/notifications/read") {
        return new Response(JSON.stringify({ updatedCount: 1 }), {
          status: 200,
        });
      }
      return new Response(null, { status: 404 });
    });

    render(
      <MemoryRouter initialEntries={["/projects/p1/stories"]}>
        <Layout>
          <p>main</p>
        </Layout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "ユーザーメニュー" }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "通知" }));

    await waitFor(() => {
      expect(screen.getByText("通知対象ストーリー")).toBeInTheDocument();
    });

    expect(screen.getByText("Hanako")).toBeInTheDocument();
  });

  it("shows invitation notification link to accept screen", async () => {
    const user = {
      id: "u1",
      email: "test@example.com",
      displayName: "Taro",
    };

    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify(user), { status: 200 });
      }
      if (url.includes("/api/auth/me/notifications?")) {
        return new Response(
          JSON.stringify({
            notifications: [
              {
                __typename: "Notification",
                id: "invite:1",
                projectId: "p1",
                kind: "member_invitation",
                storyId: null,
                storyTitle: null,
                invitationId: "inv-1",
                actorUserId: "u2",
                actorName: "Hanako",
                createdAt: "2026-04-25T09:00:00.000Z",
                message: "プロジェクト招待が届いています",
                readAt: null,
              },
            ],
            page: {
              nextCursor: null,
              hasNext: false,
            },
          }),
          { status: 200 },
        );
      }
      if (url === "/api/auth/me/notifications/read") {
        return new Response(JSON.stringify({ updatedCount: 1 }), {
          status: 200,
        });
      }
      return new Response(null, { status: 404 });
    });

    render(
      <MemoryRouter initialEntries={["/account"]}>
        <Layout>
          <p>main</p>
        </Layout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "ユーザーメニュー" }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "通知" }));

    const link = await screen.findByRole("link", { name: "招待を確認する" });
    expect(link).toHaveAttribute(
      "href",
      "/projects/p1/invitations/inv-1/accept",
    );
  });

  it("switches language immediately and persists selection", async () => {
    const user = {
      id: "u1",
      email: "test@example.com",
      displayName: "Taro",
    };

    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(user), { status: 200 }),
    );

    render(
      <MemoryRouter>
        <Layout>
          <p>main</p>
        </Layout>
      </MemoryRouter>,
    );

    const trigger = await screen.findByRole("button", {
      name: "ユーザーメニュー",
    });
    await userEvent.click(trigger);
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "English" }),
    );

    await waitFor(() => {
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("en");
    });
    expect(
      screen.getByRole("button", { name: "User menu" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "User menu" }));
    const languageLabel = screen.getByText("Language");
    const themeLabel = screen.getByText("Theme");
    const englishItem = screen.getByRole("menuitemradio", {
      name: "English",
    });
    const lightItem = screen.getByRole("menuitemradio", { name: "Light" });
    expect(languageLabel.compareDocumentPosition(englishItem)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(englishItem.compareDocumentPosition(themeLabel)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(themeLabel.compareDocumentPosition(lightItem)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByRole("menuitem", { name: "Logout" })).toHaveAttribute(
      "href",
      "/cdn-cgi/access/logout",
    );
  });

  it.each([
    { layout: "wide", width: 1280, role: "link" },
    { layout: "narrow", width: 500, role: "menuitem" },
  ] as const)("switches the $layout project and account menus between languages", async ({
    layout,
    width,
    role,
  }) => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      value: width,
      configurable: true,
    });
    vi.mocked(fetch).mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            id: "u1",
            email: "test@example.com",
            displayName: "Taro",
            projects: [],
          }),
          { status: 200 },
        ),
    );
    render(
      <MemoryRouter initialEntries={["/projects/p1/epics"]}>
        <Layout>
          <p>main</p>
        </Layout>
      </MemoryRouter>,
    );
    const expectEpicsEntry = async (name: string, menu: string) => {
      if (layout === "narrow") {
        await userEvent.click(screen.getByRole("button", { name: menu }));
      }
      expect(screen.getByRole(role, { name })).toHaveAttribute(
        "aria-current",
        "page",
      );
      if (layout === "narrow") await userEvent.keyboard("{Escape}");
    };
    const selectLanguage = async (userMenu: string, language: string) => {
      await userEvent.click(
        await screen.findByRole("button", { name: userMenu }),
      );
      fireEvent.click(
        await screen.findByRole("menuitemradio", { name: language }),
      );
    };

    await expectEpicsEntry("エピック", "メニュー");
    await selectLanguage("ユーザーメニュー", "English");
    await screen.findByRole("button", { name: "User menu" });
    await expectEpicsEntry("Epics", "Menu");
    await selectLanguage("User menu", "日本語");
    await screen.findByRole("button", { name: "ユーザーメニュー" });
    await expectEpicsEntry("エピック", "メニュー");

    Object.defineProperty(window, "innerWidth", {
      value: originalWidth,
      configurable: true,
    });
  });

  describe("project history link in the notification panel", () => {
    const user = { id: "u1", email: "test@example.com", displayName: "Taro" };

    function mockNotifications(notifications: () => Promise<Response>) {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url === "/api/auth/me") {
          return new Response(JSON.stringify(user), { status: 200 });
        }
        if (url.includes("/api/auth/me/notifications?")) {
          return notifications();
        }
        return new Response(null, { status: 404 });
      });
    }

    const empty = async () =>
      new Response(
        JSON.stringify({
          notifications: [],
          page: { nextCursor: null, hasNext: false },
        }),
        { status: 200 },
      );

    async function openPanel(path: string, children = <p>main</p>) {
      render(
        <MemoryRouter initialEntries={[path]}>
          <Layout>{children}</Layout>
        </MemoryRouter>,
      );
      await userEvent.click(
        await screen.findByRole("button", { name: "通知" }),
      );
    }

    it("replaces the skeleton when the delayed notifications arrive", async () => {
      let respond!: (value: Response) => void;
      mockNotifications(
        () =>
          new Promise<Response>((resolve) => {
            respond = resolve;
          }),
      );
      await openPanel("/projects/p1/epics");

      expect(screen.getByTestId("skeleton-shape")).toBeInTheDocument();

      await act(async () => respond(await empty()));

      expect(
        await screen.findByText("新しい通知はありません。"),
      ).toBeInTheDocument();
      expect(screen.queryByTestId("skeleton-shape")).not.toBeInTheDocument();
    });

    it.each([
      { state: "empty", response: empty, text: "新しい通知はありません。" },
      {
        state: "loading",
        response: () => new Promise<Response>(() => {}),
        text: "読み込み中...",
      },
      {
        state: "error",
        response: async () => new Response(null, { status: 500 }),
        text: "通知一覧の読み込みに失敗しました",
      },
    ])("is available while the list is $state", async ({ response, text }) => {
      mockNotifications(response);
      await openPanel("/projects/p1/epics");

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "プロジェクト履歴" }),
      ).toHaveAttribute("href", "/projects/p1/history");
    });

    it.each([
      1280, 500,
    ])("navigates by keyboard and closes the panel at width %i", async (width) => {
      const originalWidth = window.innerWidth;
      Object.defineProperty(window, "innerWidth", {
        value: width,
        configurable: true,
      });
      mockNotifications(empty);
      await openPanel(
        "/projects/p1/epics",
        <Routes>
          <Route path="/projects/:projectId/history" element="history page" />
          <Route path="*" element="other page" />
        </Routes>,
      );

      screen.getByRole("link", { name: "プロジェクト履歴" }).focus();
      await userEvent.keyboard("{Enter}");

      expect(screen.getByText("history page")).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "通知" })).toBeNull();

      await userEvent.click(screen.getByRole("button", { name: "通知" }));
      expect(
        screen.getByRole("link", { name: "プロジェクト履歴" }),
      ).toHaveAttribute("aria-current", "page");
      Object.defineProperty(window, "innerWidth", {
        value: originalWidth,
        configurable: true,
      });
    });

    it.each([
      { language: "ja", name: "通知", close: "閉じる" },
      { language: "en", name: "Notifications", close: "Close" },
    ])("names the heading and closes by button and Escape in $language", async ({
      language,
      name,
      close,
    }) => {
      await act(async () => {
        await i18n.changeLanguage(language);
      });
      mockNotifications(empty);
      render(
        <MemoryRouter>
          <Layout>
            <p>main</p>
          </Layout>
        </MemoryRouter>,
      );
      const trigger = await screen.findByRole("button", { name });

      await userEvent.click(trigger);
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: close }));
      expect(screen.queryByRole("dialog", { name })).toBeNull();

      await userEvent.click(trigger);
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog", { name })).toBeNull();
      expect(trigger).toHaveFocus();
    });

    it("follows the current project and the display language", async () => {
      mockNotifications(empty);
      await openPanel(
        "/projects/p1/epics",
        <Link to="/projects/p2/epics">switch</Link>,
      );
      await userEvent.keyboard("{Escape}");
      await userEvent.click(screen.getByRole("link", { name: "switch" }));
      await act(async () => {
        await i18n.changeLanguage("en");
      });
      await userEvent.click(
        screen.getByRole("button", { name: "Notifications" }),
      );

      expect(
        screen.getByRole("link", { name: "Project History" }),
      ).toHaveAttribute("href", "/projects/p2/history");
    });

    it.each([
      "/projects",
      "/projects/new",
      "/account",
      "/projects/p1/invitations/i1/accept",
    ])("is not shown on %s", async (path) => {
      mockNotifications(empty);
      await openPanel(path);

      expect(
        await screen.findByText("新しい通知はありません。"),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "プロジェクト履歴" }),
      ).toBeNull();
    });
  });
});
