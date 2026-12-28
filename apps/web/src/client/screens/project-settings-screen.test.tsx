import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { ProjectUsageScope } from "../contexts/project-usage-context";
import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { ProjectSettingsScreen } from "./project-settings-screen";

const mockProject = {
  id: "p1",
  name: "Test Project",
  description: "desc",
  isPublic: false,
  timezone: "Asia/Tokyo",
  sprintDurationDays: 14,
  pointScaleType: "fibonacci",
  customPointScale: null,
  estimateBugs: false,
  estimateChores: false,
  acceptancePolicy: "anyone",
  iterationStartDay: 1,
  currentUserRole: "owner",
  createdAt: "2024-01-01",
  updatedAt: "2024-01-01",
};

function renderScreen(hash = "", { withUsage = false } = {}) {
  const screenElement = <ProjectSettingsScreen />;
  return render(
    <MemoryRouter initialEntries={[`/projects/p1/settings${hash}`]}>
      <AuthErrorProvider>
        <ToastProvider>
          <Routes>
            <Route
              path="/projects/:projectId/settings"
              element={
                withUsage ? (
                  <ProjectUsageScope>{screenElement}</ProjectUsageScope>
                ) : (
                  screenElement
                )
              }
            />
            <Route path="/projects" element={<p>Projects Screen</p>} />
          </Routes>
        </ToastProvider>
      </AuthErrorProvider>
    </MemoryRouter>,
  );
}

describe("ProjectSettingsScreen", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows loading state then project settings", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/api/projects/p1") && !url.includes("/projects/")) {
        // Breadcrumb fetch for /api/projects
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();

    expect(screen.getByTestId("skeleton-shape")).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "プロジェクト設定" }),
      ).toBeInTheDocument();
    });

    expect(screen.getByLabelText("プロジェクト名")).toHaveValue("Test Project");
    expect(screen.queryByText("読み込み中...")).not.toBeInTheDocument();
  });

  it("shows error on fetch failure", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 500 }));

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByText("プロジェクトの読み込みに失敗しました"),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId("skeleton-shape")).not.toBeInTheDocument();
  });

  it("shows link to API key management screen", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/api/projects/p1") && !url.includes("/projects/")) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "APIキー管理を開く" }),
      ).toHaveAttribute("href", "/projects/p1/api-keys");
    });
  });

  it("saves who may accept", async () => {
    vi.mocked(fetch).mockImplementation(async (_input, init) =>
      Response.json({
        project:
          init?.method === "PATCH"
            ? { ...mockProject, acceptancePolicy: "humans_only" }
            : mockProject,
      }),
    );
    renderScreen();
    const checkbox = await screen.findByRole("checkbox", {
      name: i18n.t("projectSettingsScreen.acceptance.humansOnly"),
    });
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);

    await waitFor(() => expect(checkbox).toBeChecked());
    expect(fetch).toHaveBeenCalledWith(
      "/api/projects/p1/settings",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ acceptancePolicy: "humans_only" }),
      }),
    );
  });

  it("hides API key management link for non-owner", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/api/projects/p1") && !url.includes("/projects/")) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          project: { ...mockProject, currentUserRole: "member" },
        }),
        { status: 200 },
      );
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: "APIキー管理を開く" }),
      ).not.toBeInTheDocument();
    });
  });

  it("submits delete request only when confirmation name matches", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (
        url.includes("/api/projects/p1") &&
        !url.includes("/projects/") &&
        (!init || !("method" in init) || init.method !== "DELETE")
      ) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.endsWith("/api/projects/p1") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "プロジェクトを削除する" }),
      ).toBeInTheDocument();
    });

    const submitButton = screen.getByRole("button", {
      name: "プロジェクトを削除する",
    });
    expect(submitButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("確認用プロジェクト名"), {
      target: { value: "Wrong Name" },
    });
    expect(submitButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("確認用プロジェクト名"), {
      target: { value: "Test Project" },
    });
    expect(submitButton).not.toBeDisabled();
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/projects/p1",
        expect.objectContaining({ method: "DELETE" }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText("Projects Screen")).toBeInTheDocument();
    });
  });

  it("keeps the delete form disabled while the request is in flight", async () => {
    vi.mocked(fetch).mockImplementation(async (_input, init) => {
      if (init?.method === "DELETE") {
        return new Promise<Response>(() => {});
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();

    const submitButton = await screen.findByRole("button", {
      name: "プロジェクトを削除する",
    });
    const input = screen.getByLabelText("確認用プロジェクト名");
    fireEvent.change(input, { target: { value: "Test Project" } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(input).toBeDisabled();
    });
    expect(submitButton).toBeDisabled();
  });

  it("shows specific error message when project is not found on delete", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (
        url.includes("/api/projects/p1") &&
        !url.includes("/projects/") &&
        (!init || !("method" in init) || init.method !== "DELETE")
      ) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.endsWith("/api/projects/p1") && init?.method === "DELETE") {
        return new Response(
          JSON.stringify({
            error: "Project not found",
            code: "project_not_found",
          }),
          { status: 404 },
        );
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "プロジェクトを削除する" }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("確認用プロジェクト名"), {
      target: { value: "Test Project" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "プロジェクトを削除する" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "対象プロジェクトが見つかりません。既に削除されている可能性があります。",
        ),
      ).toBeInTheDocument();
    });
  });

  it("shows specific error message when project name mismatch on delete", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (
        url.includes("/api/projects/p1") &&
        !url.includes("/projects/") &&
        (!init || !("method" in init) || init.method !== "DELETE")
      ) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.endsWith("/api/projects/p1") && init?.method === "DELETE") {
        return new Response(
          JSON.stringify({
            error: "Project name does not match",
            code: "project_name_mismatch",
          }),
          { status: 400 },
        );
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "プロジェクトを削除する" }),
      ).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText("確認用プロジェクト名"), {
      target: { value: "Test Project" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "プロジェクトを削除する" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText("確認用のプロジェクト名が一致しません"),
      ).toBeInTheDocument();
    });
  });

  it("shows specific error message when delete is forbidden", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (
        url.includes("/api/projects/p1") &&
        !url.includes("/projects/") &&
        (!init || !("method" in init) || init.method !== "DELETE")
      ) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.endsWith("/api/projects/p1") && init?.method === "DELETE") {
        return new Response(
          JSON.stringify({
            error: "Only project owners can delete this project.",
          }),
          { status: 403 },
        );
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "プロジェクトを削除する" }),
      ).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText("確認用プロジェクト名"), {
      target: { value: "Test Project" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "プロジェクトを削除する" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "プロジェクトを削除する権限がありません。オーナーに依頼してください。",
        ),
      ).toBeInTheDocument();
    });
  });

  it("shows generic error message when delete fails unexpectedly", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (
        url.includes("/api/projects/p1") &&
        !url.includes("/projects/") &&
        (!init || !("method" in init) || init.method !== "DELETE")
      ) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.endsWith("/api/projects/p1") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ error: "Unexpected failure" }), {
          status: 500,
        });
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    renderScreen();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "プロジェクトを削除する" }),
      ).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText("確認用プロジェクト名"), {
      target: { value: "Test Project" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "プロジェクトを削除する" }),
    );

    await waitFor(() => {
      expect(
        screen.getByText("プロジェクトの削除に失敗しました"),
      ).toBeInTheDocument();
    });
  });

  it("renders English labels without Japanese text when the language is en", async () => {
    await i18n.changeLanguage("en");
    vi.mocked(fetch).mockImplementation(async () => {
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });

    const { container } = renderScreen();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Project settings" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Project name")).toHaveValue("Test Project");
    expect(screen.getByLabelText("Iteration length")).toBeInTheDocument();
    expect(screen.getByText("Delete project")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/);
  });

  it("shows English owner guidance to non-owners when the language is en", async () => {
    await i18n.changeLanguage("en");
    vi.mocked(fetch).mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          project: { ...mockProject, currentUserRole: "member" },
        }),
        { status: 200 },
      );
    });

    renderScreen();

    await waitFor(() => {
      expect(
        screen.getAllByText(
          "Owner permission is required to change these settings.",
        ).length,
      ).toBeGreaterThan(0);
    });
  });

  const saveOperations = [
    {
      name: "general settings",
      save: () =>
        fireEvent.submit(
          screen.getByLabelText(i18n.t("projectSettingsScreen.general.name")),
        ),
    },
    {
      name: "point scale",
      save: () =>
        fireEvent.submit(
          screen.getByRole("radio", {
            name: i18n.t("projectSettingsScreen.pointScale.types.fibonacci"),
          }),
        ),
    },
    {
      name: "estimate settings",
      save: () =>
        fireEvent.click(
          screen.getByLabelText(i18n.t("projectSettingsScreen.estimate.bugs")),
        ),
    },
    {
      name: "iteration settings",
      save: () => {
        const length = screen.getByLabelText(
          i18n.t("projectSettingsScreen.iteration.length"),
        );
        fireEvent.change(length, { target: { value: "7" } });
        fireEvent.submit(length);
      },
    },
  ];

  function mockSaveFailure(status: number, body: object) {
    vi.mocked(fetch).mockImplementation(async (_input, init) => {
      if (init?.method === "PATCH") {
        return new Response(JSON.stringify(body), { status });
      }
      return new Response(JSON.stringify({ project: mockProject }), {
        status: 200,
      });
    });
  }

  describe.each([
    { language: "ja", message: "このプロジェクトは閲覧のみ可能です。" },
    { language: "en", message: "This project is view only." },
  ])("saving while suspended ($language)", ({ language, message }) => {
    it.each(
      saveOperations,
    )("shows the localized read-only reason for $name", async ({ save }) => {
      await i18n.changeLanguage(language);
      mockSaveFailure(403, {
        error: "API message that must not be shown",
        code: "PROJECT_SUSPENDED",
      });
      renderScreen();
      await screen.findByLabelText(
        i18n.t("projectSettingsScreen.general.name"),
      );

      save();

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(
        screen.queryByText("API message that must not be shown"),
      ).not.toBeInTheDocument();
    });
  });

  it.each(
    saveOperations,
  )("keeps the API message for another 403 on $name", async ({ save }) => {
    await i18n.changeLanguage("ja");
    mockSaveFailure(403, {
      error: "This project is suspended and read-only.",
    });
    renderScreen();
    await screen.findByLabelText(i18n.t("projectSettingsScreen.general.name"));

    save();

    expect(
      await screen.findByText("This project is suspended and read-only."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("このプロジェクトは閲覧のみ可能です。"),
    ).not.toBeInTheDocument();
  });

  describe("project usage state", () => {
    function mockUsage(role: "owner" | "member", state: () => string) {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : (input as Request).url;
        const body =
          url === "/api/projects/p1/usage"
            ? { access: { kind: state() }, role }
            : url.startsWith("/api/usage/operations")
              ? { projects: [], operationsAvailable: true }
              : url.endsWith("/members")
                ? { currentMemberRole: role, members: [] }
                : { project: { ...mockProject, currentUserRole: role } };
        return new Response(JSON.stringify(body), { status: 200 });
      });
    }

    const label = (key: string) => screen.getByLabelText(i18n.t(key));
    const pointScale = (type: string) =>
      screen.getByRole("radio", {
        name: i18n.t(`projectSettingsScreen.pointScale.types.${type}`),
      });
    const ownerFields = () => [
      label("projectSettingsScreen.general.name"),
      label("projectSettingsScreen.general.description"),
      label("projectSettingsScreen.general.isPublic"),
      label("projectSettingsScreen.general.timezone"),
      label("projectSettingsScreen.estimate.bugs"),
      label("projectSettingsScreen.estimate.chores"),
      label("projectSettingsScreen.acceptance.humansOnly"),
      label("projectSettingsScreen.iteration.length"),
      label("projectSettingsScreen.iteration.startDay"),
    ];
    const saveButtons = () =>
      screen.getAllByRole("button", {
        name: i18n.t("projectSettingsScreen.save"),
      });
    const patchCalls = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([, init]) => init?.method === "PATCH");
    const submitAllForms = () => {
      for (const field of [
        label("projectSettingsScreen.general.name"),
        pointScale("fibonacci"),
        label("projectSettingsScreen.iteration.length"),
      ]) {
        fireEvent.submit(field);
      }
      fireEvent.click(label("projectSettingsScreen.estimate.bugs"));
    };

    beforeEach(async () => {
      await i18n.changeLanguage("ja");
    });

    it.each([
      { state: "read_only", role: "owner" },
      { state: "read_only", role: "member" },
      { state: "unknown", role: "owner" },
      { state: "unknown", role: "member" },
    ] as const)("disables every setting and sends no PATCH ($state, $role)", async ({
      state,
      role,
    }) => {
      mockUsage(role, () => state);
      renderScreen("", { withUsage: true });
      await screen.findByTestId("project-usage-banner");
      await screen.findByLabelText(
        i18n.t("projectSettingsScreen.general.name"),
      );

      expect(label("projectSettingsScreen.general.name")).toHaveValue(
        "Test Project",
      );
      for (const field of ownerFields()) expect(field).toBeDisabled();
      expect(pointScale("fibonacci")).toBeDisabled();
      expect(pointScale("custom")).toBeDisabled();
      for (const button of saveButtons()) expect(button).toBeDisabled();

      submitAllForms();

      expect(patchCalls()).toHaveLength(0);
    });

    it.each([
      "read_only",
      "unknown",
    ])("keeps project deletion available to the owner (%s)", async (state) => {
      mockUsage("owner", () => state);
      renderScreen("", { withUsage: true });
      await screen.findByTestId("project-usage-banner");

      const confirm = await screen.findByLabelText(
        i18n.t("projectSettingsScreen.danger.confirmName"),
      );
      expect(confirm).toBeEnabled();
      fireEvent.change(confirm, { target: { value: "Test Project" } });
      expect(
        screen.getByRole("button", {
          name: i18n.t("projectSettingsScreen.danger.delete"),
        }),
      ).toBeEnabled();
    });

    it.each([
      { role: "owner", ownerFieldsEnabled: true },
      { role: "member", ownerFieldsEnabled: false },
    ] as const)("follows the role permission when available ($role)", async ({
      role,
      ownerFieldsEnabled,
    }) => {
      mockUsage(role, () => "available");
      renderScreen("", { withUsage: true });
      await waitFor(() => expect(pointScale("fibonacci")).toBeEnabled());

      for (const field of ownerFields()) {
        expect(field.matches(":disabled")).toBe(!ownerFieldsEnabled);
      }

      fireEvent.submit(pointScale("fibonacci"));

      await waitFor(() => expect(patchCalls()).toHaveLength(1));
    });

    it("re-enables editing once the project becomes available again", async () => {
      let state = "read_only";
      mockUsage("owner", () => state);
      renderScreen("", { withUsage: true });
      await screen.findByTestId("project-usage-banner");
      await screen.findByLabelText(
        i18n.t("projectSettingsScreen.general.name"),
      );
      expect(label("projectSettingsScreen.general.name")).toBeDisabled();

      state = "available";
      fireEvent(document, new Event("visibilitychange"));

      await waitFor(() =>
        expect(label("projectSettingsScreen.general.name")).toBeEnabled(),
      );
      fireEvent.submit(label("projectSettingsScreen.general.name"));
      await waitFor(() => expect(patchCalls()).toHaveLength(1));
    });
  });

  describe("section index", () => {
    function mockScreen(role: "owner" | "member", mode: string) {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : (input as Request).url;
        const body =
          url === "/api/usage/mode"
            ? { mode }
            : url.endsWith("/ownership-transfer")
              ? { transfer: null }
              : url.startsWith("/api/usage/")
                ? { projects: [], operationsAvailable: true }
                : url.endsWith("/members")
                  ? { currentMemberRole: role, members: [] }
                  : { project: { ...mockProject, currentUserRole: role } };
        return new Response(JSON.stringify(body), { status: 200 });
      });
    }

    function indexEntries() {
      const nav = screen.getByRole("navigation", {
        name: i18n.t("projectSettingsScreen.sectionIndex"),
      });
      return within(nav)
        .queryAllByRole("link")
        .map((link) => ({
          href: link.getAttribute("href"),
          title: link.textContent,
        }));
    }

    function renderedSections() {
      return screen.getAllByRole("region").map((section) => ({
        href: `#${section.id}`,
        title: within(section).getByRole("heading", { level: 2 }).textContent,
      }));
    }

    it.each([
      {
        language: "ja",
        role: "owner",
        mode: "control-plane",
        ids: [
          "general",
          "point-scale",
          "estimate",
          "acceptance",
          "iteration",
          "labels",
          "api-keys",
          "usage",
          "ownership-transfer",
          "delete",
        ],
      },
      {
        language: "en",
        role: "owner",
        mode: "self-hosted",
        ids: [
          "general",
          "point-scale",
          "estimate",
          "acceptance",
          "iteration",
          "labels",
          "api-keys",
          "delete",
        ],
      },
      {
        language: "ja",
        role: "member",
        mode: "control-plane",
        ids: [
          "general",
          "point-scale",
          "estimate",
          "acceptance",
          "iteration",
          "labels",
        ],
      },
    ] as const)("links to exactly the sections shown to a $role ($mode, $language)", async ({
      language,
      role,
      mode,
      ids,
    }) => {
      await i18n.changeLanguage(language);
      mockScreen(role, mode);
      renderScreen();

      await waitFor(() => {
        expect(indexEntries().map((entry) => entry.href)).toEqual(
          ids.map((id) => `#settings-${id}`),
        );
        expect(indexEntries()).toEqual(renderedSections());
      });
    });

    it("makes each destination focusable without losing form input", async () => {
      await i18n.changeLanguage("ja");
      mockScreen("owner", "self-hosted");
      renderScreen();

      const name = await screen.findByLabelText(
        i18n.t("projectSettingsScreen.general.name"),
      );
      fireEvent.change(name, { target: { value: "Unsaved name" } });
      fireEvent.click(
        screen.getByRole("link", {
          name: i18n.t("projectSettingsScreen.danger.title"),
        }),
      );

      expect(
        screen.getByRole("region", {
          name: i18n.t("projectSettingsScreen.danger.title"),
        }),
      ).toHaveAttribute("tabindex", "-1");
      expect(name).toHaveValue("Unsaved name");
    });

    it("moves to the section named by the URL once it is rendered", async () => {
      await i18n.changeLanguage("ja");
      mockScreen("owner", "control-plane");
      const scrolled: string[] = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this.id);
      };

      renderScreen("#settings-usage");

      await waitFor(() => {
        expect(scrolled).toEqual(["settings-usage"]);
      });
      expect(document.activeElement).toHaveAttribute("id", "settings-usage");
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
  });
});
