import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { i18n } from "../i18n/config";
import { ProjectApiKeysScreen } from "./project-api-keys-screen";

const buildJsonResponse = (body: unknown, status = 200): Response => {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
};

describe("ProjectApiKeysScreen", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await i18n.changeLanguage("ja");
  });

  const renderScreen = () =>
    render(
      <MemoryRouter initialEntries={["/projects/project-1/api-keys"]}>
        <AuthErrorProvider>
          <Routes>
            <Route
              path="/projects/:projectId/api-keys"
              element={<ProjectApiKeysScreen />}
            />
          </Routes>
        </AuthErrorProvider>
      </MemoryRouter>,
    );

  const mockIssue = () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (_input, init) =>
      init?.method === "POST"
        ? buildJsonResponse({ rawKey: "sk_raw" }, 201)
        : buildJsonResponse({ apiKeys: [] }),
    );
    return fetchMock;
  };

  const postedScopes = (fetchMock: ReturnType<typeof mockIssue>) => {
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    return JSON.parse(String(post?.[1]?.body)).scopes;
  };

  it("issues a key with the selected scopes and resets the selection", async () => {
    const fetchMock = mockIssue();
    renderScreen();

    const storyWrite = screen.getByRole("checkbox", {
      name: "ストーリーの書き込み",
    });
    expect(storyWrite).toBeChecked();
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);

    fireEvent.click(storyWrite);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Artifact の読み取り" }),
    );
    fireEvent.change(screen.getByLabelText("キー名"), {
      target: { value: "Reader" },
    });
    fireEvent.click(screen.getByRole("button", { name: "発行" }));

    await waitFor(() => {
      expect(screen.getByText("sk_raw")).toBeInTheDocument();
    });
    expect(postedScopes(fetchMock)).toEqual(["artifact:read"]);
    expect(
      screen.getByRole("checkbox", { name: "ストーリーの書き込み" }),
    ).toBeChecked();
  });

  it("offers read access when only artifact write is selected", () => {
    mockIssue();
    renderScreen();
    const artifactRead = screen.getByRole("checkbox", {
      name: "Artifact の読み取り",
    });

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Artifact の書き込み" }),
    );
    expect(artifactRead).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "読み取りも付与する" }));

    expect(artifactRead).toBeChecked();
    expect(artifactRead).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "読み取りも付与する" }),
    ).not.toBeInTheDocument();
  });

  it("does not issue a key without any scope", () => {
    const fetchMock = mockIssue();
    renderScreen();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "ストーリーの書き込み" }),
    );
    fireEvent.change(screen.getByLabelText("キー名"), {
      target: { value: "Empty" },
    });
    fireEvent.click(screen.getByRole("button", { name: "発行" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "権限を1つ以上選んでください",
    );
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(false);
  });

  it("keeps the list when the language changes", async () => {
    const fetchMock = mockIssue();
    renderScreen();
    await screen.findByText("APIキーはまだありません。");

    await act(() => i18n.changeLanguage("en"));

    expect(screen.getByText("No API keys yet.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows scope names in English", async () => {
    await i18n.changeLanguage("en");
    mockIssue();
    renderScreen();

    expect(
      screen.getByRole("checkbox", { name: "Write artifacts" }),
    ).toBeInTheDocument();
  });

  it("shows API key list", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/projects/") && url.includes("/api-keys")) {
        return buildJsonResponse({
          apiKeys: [
            {
              id: "key-1",
              projectId: "project-1",
              name: "CLI Key",
              keyPrefix: "tsk_live_abc",
              scopes: ["story:write"],
              lastUsedAt: null,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      if (url.endsWith("/api/projects")) {
        return buildJsonResponse({
          projects: [
            { id: "project-1", name: "Project One", sprintDurationDays: 14 },
          ],
        });
      }
      return buildJsonResponse({ error: "unexpected" }, 500);
    });

    render(
      <MemoryRouter initialEntries={["/projects/project-1/api-keys"]}>
        <AuthErrorProvider>
          <Routes>
            <Route
              path="/projects/:projectId/api-keys"
              element={<ProjectApiKeysScreen />}
            />
          </Routes>
        </AuthErrorProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("CLI Key")).toBeInTheDocument();
    });
    expect(screen.getByText("prefix: tsk_live_abc")).toBeInTheDocument();
    expect(screen.getByText("権限: ストーリーの書き込み")).toBeInTheDocument();
  });

  it("issues API key and shows raw key once", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (_input, init) => {
      if (!init?.method) {
        return buildJsonResponse({ apiKeys: [] });
      }
      if (init.method === "POST") {
        return buildJsonResponse(
          {
            apiKey: {
              id: "key-2",
              projectId: "project-1",
              name: "Automation Key",
              keyPrefix: "tsk_live_xyz",
              scopes: ["story:write"],
              lastUsedAt: null,
              createdAt: "2026-01-02T00:00:00.000Z",
              updatedAt: "2026-01-02T00:00:00.000Z",
            },
            rawKey: "tsk_live_raw_secret",
          },
          201,
        );
      }
      return buildJsonResponse({ error: "unexpected" }, 500);
    });

    render(
      <MemoryRouter initialEntries={["/projects/project-1/api-keys"]}>
        <AuthErrorProvider>
          <Routes>
            <Route
              path="/projects/:projectId/api-keys"
              element={<ProjectApiKeysScreen />}
            />
          </Routes>
        </AuthErrorProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("既存のAPIキー")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("キー名"), {
      target: { value: "Automation Key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "発行" }));

    await waitFor(() => {
      expect(screen.getByText("tsk_live_raw_secret")).toBeInTheDocument();
    });
    expect(screen.getByText("Automation Key")).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/api-keys",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Automation Key",
          scopes: ["story:write"],
          expiresInDays: 90,
        }),
      }),
    );
  });

  it("revokes API key", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (!init?.method) {
        return buildJsonResponse({
          apiKeys: [
            {
              id: "key-3",
              projectId: "project-1",
              name: "Old Key",
              keyPrefix: "tsk_live_old",
              scopes: ["story:write"],
              lastUsedAt: null,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      if (init.method === "DELETE" && url.endsWith("/api-keys/key-3")) {
        return new Response(null, { status: 204 });
      }
      return buildJsonResponse({ error: "unexpected" }, 500);
    });

    render(
      <MemoryRouter initialEntries={["/projects/project-1/api-keys"]}>
        <AuthErrorProvider>
          <Routes>
            <Route
              path="/projects/:projectId/api-keys"
              element={<ProjectApiKeysScreen />}
            />
          </Routes>
        </AuthErrorProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Old Key")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "失効" }));

    await waitFor(() => {
      expect(screen.queryByText("Old Key")).not.toBeInTheDocument();
    });
  });

  it("shows permission denied for non-owner", async () => {
    vi.mocked(fetch).mockResolvedValue(
      buildJsonResponse(
        { error: "Only project owners can manage API keys." },
        403,
      ),
    );

    render(
      <MemoryRouter initialEntries={["/projects/project-1/api-keys"]}>
        <AuthErrorProvider>
          <Routes>
            <Route
              path="/projects/:projectId/api-keys"
              element={<ProjectApiKeysScreen />}
            />
          </Routes>
        </AuthErrorProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Only project owners can manage API keys."),
      ).toBeInTheDocument();
    });
  });

  it("issues a key for tm with the chosen expiry and resets it", async () => {
    const fetchMock = mockIssue();
    renderScreen();
    const expiry = screen.getByRole("combobox", { name: "有効期限" });
    expect(expiry).toHaveValue("90");

    fireEvent.click(
      screen.getByRole("checkbox", { name: "tm（CLI）からの利用" }),
    );
    fireEvent.change(expiry, { target: { value: "365" } });
    fireEvent.change(screen.getByLabelText("キー名"), {
      target: { value: "Cloud" },
    });
    fireEvent.click(screen.getByRole("button", { name: "発行" }));

    await waitFor(() => {
      expect(screen.getByText("sk_raw")).toBeInTheDocument();
    });
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      name: "Cloud",
      scopes: ["cli", "story:write"],
      expiresInDays: 365,
    });
    expect(expiry).toHaveValue("90");
  });

  it("shows each key's expiry and marks expired keys", async () => {
    await i18n.changeLanguage("en");
    const key = (id: string, expiresAt: string | null) => ({
      id,
      name: id,
      keyPrefix: "sk_0000000",
      scopes: ["cli"],
      lastUsedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt,
    });
    vi.mocked(fetch).mockResolvedValue(
      buildJsonResponse({
        apiKeys: [
          key("past", "2000-01-01T00:00:00.000Z"),
          key("future", "2999-01-01T00:00:00.000Z"),
          key("legacy", null),
          { ...key("older-server", null), expiresAt: undefined },
        ],
      }),
    );
    renderScreen();

    const item = async (name: string) =>
      (await screen.findByText(name)).closest("li") as HTMLElement;
    expect(await item("past")).toHaveTextContent("Expired");
    expect(await item("future")).toHaveTextContent("Expires: ");
    expect(await item("future")).not.toHaveTextContent("Expired");
    expect(await item("legacy")).toHaveTextContent("Expires: Never");
    expect(await item("older-server")).not.toHaveTextContent("Expired");
  });
});
