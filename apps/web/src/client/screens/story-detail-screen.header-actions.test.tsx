import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { StoryDetailScreen } from "./story-detail-screen";

vi.mock("../components/rich-text-editor", () => ({
  RichTextEditor: () => null,
}));

const story = {
  __typename: "Story",
  id: "story-1",
  storyNumber: 1,
  projectId: "project-1",
  title: "Sample story",
  description: "",
  type: "feature",
  status: "Started",
  statusChangedAt: "2026-01-01T00:00:00.000Z",
  storyPoint: 2,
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

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("StoryDetailScreen header actions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the error and the saved status again when saving fails", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "PATCH") {
          return json({ error: "save refused" }, 500);
        }
        if (url.endsWith("/stories/1")) return json({ story });
        if (url.includes("/timeline")) {
          return json({ entries: [], timeline: [], nextCursor: null });
        }
        if (url.includes("/attachments")) return json({ attachments: [] });
        if (url === "/api/projects") return json({ projects: [] });
        return json({}, 404);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={["/projects/project-1/stories/1"]}>
          <AuthErrorProvider>
            <ToastProvider>
              <Routes>
                <Route
                  path="/projects/:projectId/stories/:storyNumber"
                  element={<StoryDetailScreen />}
                />
              </Routes>
            </ToastProvider>
          </AuthErrorProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));

    expect(
      await screen.findByText(
        i18n.t("storyMultiPanelScreen.mutation.updateFailed", {
          message: "save refused",
        }),
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Finish" })).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: "Deliver" })).toBeNull();
  });
});
