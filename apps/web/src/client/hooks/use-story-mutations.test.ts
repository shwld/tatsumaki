import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { act } from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { planStoryMoveToPanel } from "../lib/story-panel-transition";
import { storyQueryKeys } from "./story-query-keys";
import type { PanelType } from "../lib/panel-visibility";
import type { Story } from "../types/story";
import { useStoryMutations } from "./use-story-mutations";
import type {
  PanelRollbackSnapshot,
  usePanelStoriesQuery,
} from "./use-panel-stories-query";

const PROJECT_ID = "project-1";
const CURRENT_ITERATION_ID = "iter-current";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    );
  };
}

function deferredResponse() {
  let resolve: (value: Response) => void = () => {};
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function buildStory(overrides: Partial<Story> = {}): Story {
  return {
    __typename: "Story",
    id: "story-1",
    projectId: PROJECT_ID,
    title: "Story 1",
    description: "desc",
    type: "feature",
    status: "Unstarted",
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
    ...overrides,
    storyNumber: overrides.storyNumber ?? 1,
  };
}

function createPanelQueriesMock() {
  const snapshot: PanelRollbackSnapshot = {};
  const applyStoryUpdate = vi.fn();
  const mock = {
    cancelPanels: vi.fn(async () => {}),
    resumeInterruptedPages: vi.fn(async () => {}),
    snapshotPanels: vi.fn(() => snapshot),
    restorePanelsSnapshot: vi.fn(),
    applyStoryUpdate,
    applySavedStory: applyStoryUpdate,
    applyStoriesUpdate: vi.fn(),
    replacePanelStories: vi.fn(),
    removeStory: vi.fn(),
    invalidatePanels: vi.fn(async () => {}),
  };
  return mock as unknown as ReturnType<typeof usePanelStoriesQuery>;
}

const moveSave = () => ({
  snapshot: {},
  dropPosition: 1,
  isSuperseded: () => false,
});

function renderStoryMutations(
  panelQueries: ReturnType<typeof usePanelStoriesQuery>,
) {
  return renderHook(
    () =>
      useStoryMutations({
        projectId: PROJECT_ID,
        panelQueries,
        notifySessionExpired: vi.fn(),
        setForbidden: vi.fn(),
        setError: vi.fn(),
        showToast: vi.fn(),
      }),
    { wrapper: createWrapper() },
  );
}

describe("useStoryMutations", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("applies optimistic status update immediately and keeps rollback data", async () => {
    const story = buildStory();
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();
    const notifySessionExpired = vi.fn();
    const setForbidden = vi.fn();
    const setError = vi.fn();
    const showToast = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL): Promise<Response> => {
        const url = String(input);
        if (
          url === `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}`
        ) {
          return deferred.promise;
        }
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        });
      }),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired,
          setForbidden,
          setError,
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    let promise: Promise<Story> | null = null;
    await act(async () => {
      promise = result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Started",
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });
    if (!promise) {
      throw new Error("mutation promise was not created");
    }

    expect(panelQueries.cancelPanels).toHaveBeenCalledTimes(1);
    expect(panelQueries.snapshotPanels).toHaveBeenCalledTimes(1);
    expect(panelQueries.applyStoryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: story.id,
        status: "Started",
        iterationId: CURRENT_ITERATION_ID,
      }),
    );

    deferred.resolve(
      new Response(
        JSON.stringify({
          story: {
            ...story,
            status: "Started",
            iterationId: CURRENT_ITERATION_ID,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await expect(promise).resolves.toEqual(
      expect.objectContaining({
        status: "Started",
        iterationId: CURRENT_ITERATION_ID,
      }),
    );
    expect(notifySessionExpired).not.toHaveBeenCalled();
    expect(setForbidden).not.toHaveBeenCalled();
  });

  it("does not apply intermediate status to panels while a newer status is pending", async () => {
    const story = buildStory();
    const panelQueries = createPanelQueriesMock();
    const showToast = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { status: string };
        return new Response(
          JSON.stringify({ story: { ...story, status: body.status } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );
    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError: vi.fn(),
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    await act(async () => {
      await result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Started",
        currentIterationId: CURRENT_ITERATION_ID,
        hasNewerPendingStatus: () => true,
      });
    });
    expect(panelQueries.applyStoryUpdate).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Finished",
        currentIterationId: CURRENT_ITERATION_ID,
        hasNewerPendingStatus: () => false,
      });
    });
    expect(panelQueries.applyStoryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "Finished" }),
    );
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    "Started",
    "Finished",
    "Delivered",
    "Accepted",
  ] as const)("sends one PATCH when a story outside an iteration becomes %s", async (nextStatus) => {
    const story = buildStory();
    const fetchMock = vi.fn(
      async (_input: string | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            story: {
              ...story,
              status: nextStatus,
              iterationId: CURRENT_ITERATION_ID,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderStoryMutations(createPanelQueriesMock());

    await act(async () => {
      await result.current.statusMutation.mutateAsync({
        story,
        nextStatus,
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}`,
    );
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ status: nextStatus });
  });

  it("takes a story out of the Icebox with the same PATCH that starts it", async () => {
    const story = buildStory({ isIcebox: true });
    const fetchMock = vi.fn(
      async (_input: string | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            story: {
              ...story,
              status: "Started",
              iterationId: CURRENT_ITERATION_ID,
              isIcebox: false,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const panelQueries = createPanelQueriesMock();
    const { result } = renderStoryMutations(panelQueries);

    await act(async () => {
      await result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Started",
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      status: "Started",
      isIcebox: false,
    });
    expect(panelQueries.applyStoryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: story.id,
        status: "Started",
        iterationId: CURRENT_ITERATION_ID,
        isIcebox: false,
      }),
    );
  });

  it.each([
    ["no iteration is loaded", null],
    ["the loaded iteration is stale", "iter-old"],
  ])("reloads the iterations when %s and the server uses a new one", async (_name, loadedIterationId) => {
    const story = buildStory();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              story: { ...story, status: "Started", iterationId: "iter-new" },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const { result } = renderStoryMutations(createPanelQueriesMock());

    await act(async () => {
      await result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Started",
        currentIterationId: loadedIterationId,
      });
    });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: storyQueryKeys.projectBootstrap(PROJECT_ID),
    });
    invalidate.mockRestore();
  });

  it("rolls back optimistic status update when request fails", async () => {
    const story = buildStory();
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();
    const notifySessionExpired = vi.fn();
    const setForbidden = vi.fn();
    const setError = vi.fn();
    const showToast = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL): Promise<Response> => {
        const url = String(input);
        if (
          url === `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}`
        ) {
          return deferred.promise;
        }
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        });
      }),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired,
          setForbidden,
          setError,
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    let mutationPromise: Promise<Story> | null = null;
    await act(async () => {
      mutationPromise = result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Started",
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });
    if (!mutationPromise) {
      throw new Error("mutation promise was not created");
    }

    deferred.resolve(
      new Response(JSON.stringify({ error: "status failed" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(mutationPromise).rejects.toBeInstanceOf(Error);
    await waitFor(() => {
      expect(panelQueries.restorePanelsSnapshot).toHaveBeenCalledTimes(1);
    });
    expect(setError).toHaveBeenCalledWith("status failed");
    expect(showToast).toHaveBeenCalledWith(
      "error",
      "ステータスの更新に失敗しました。再度お試しください。",
    );
  });

  it("keeps current iteration when status is changed to Unstarted", async () => {
    const story = buildStory({
      status: "Started",
      iterationId: CURRENT_ITERATION_ID,
    });
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (input: string | URL, init?: RequestInit): Promise<Response> => {
          const url = String(input);
          if (
            url ===
              `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}` &&
            init?.method === "PATCH"
          ) {
            return deferred.promise;
          }
          return new Response(JSON.stringify({ error: "not found" }), {
            status: 404,
          });
        },
      ),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError: vi.fn(),
          showToast: vi.fn(),
        }),
      { wrapper: createWrapper() },
    );

    let promise: Promise<Story> | null = null;
    await act(async () => {
      promise = result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Unstarted",
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });

    expect(panelQueries.applyStoryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: story.id,
        status: "Unstarted",
        iterationId: CURRENT_ITERATION_ID,
      }),
    );

    deferred.resolve(
      new Response(
        JSON.stringify({
          story: {
            ...story,
            status: "Unstarted",
            iterationId: CURRENT_ITERATION_ID,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await expect(promise).resolves.toEqual(
      expect.objectContaining({
        status: "Unstarted",
        iterationId: CURRENT_ITERATION_ID,
      }),
    );
  });

  it("clears non-current iteration when status is changed to Unstarted", async () => {
    const story = buildStory({
      status: "Started",
      iterationId: "iter-old",
    });
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (input: string | URL, init?: RequestInit): Promise<Response> => {
          const url = String(input);
          if (
            url ===
              `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}` &&
            init?.method === "PATCH"
          ) {
            return deferred.promise;
          }
          return new Response(JSON.stringify({ error: "not found" }), {
            status: 404,
          });
        },
      ),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError: vi.fn(),
          showToast: vi.fn(),
        }),
      { wrapper: createWrapper() },
    );

    let promise: Promise<Story> | null = null;
    await act(async () => {
      promise = result.current.statusMutation.mutateAsync({
        story,
        nextStatus: "Unstarted",
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });

    expect(panelQueries.applyStoryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: story.id,
        status: "Unstarted",
        iterationId: null,
      }),
    );

    deferred.resolve(
      new Response(
        JSON.stringify({
          story: {
            ...story,
            status: "Unstarted",
            iterationId: null,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await expect(promise).resolves.toEqual(
      expect.objectContaining({
        status: "Unstarted",
        iterationId: null,
      }),
    );
  });

  it("shows a panel drop before saving it", async () => {
    const story = buildStory();
    const plan = planStoryMoveToPanel({
      story,
      targetPanel: "Current",
      currentIterationId: CURRENT_ITERATION_ID,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    const panelQueries = createPanelQueriesMock();
    const setError = vi.fn();
    const showToast = vi.fn();

    const fetchMock = vi.fn(
      async (input: string | URL, init?: RequestInit): Promise<Response> => {
        const url = String(input);
        if (
          url ===
            `/api/projects/${PROJECT_ID}/iterations/${CURRENT_ITERATION_ID}/stories` &&
          init?.method === "POST"
        ) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (
          url === `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}`
        ) {
          return new Response(JSON.stringify({ error: "not found" }), {
            status: 404,
          });
        }
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        });
      },
    );

    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError,
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    const movedStory = { ...story, iterationId: CURRENT_ITERATION_ID };
    await act(async () => {
      await result.current.showPanelMove({
        movedStory,
        targetPanel: "Current",
        dropOrder: [movedStory],
      });
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(panelQueries.applyStoryUpdate).toHaveBeenCalledWith(movedStory);
    expect(panelQueries.replacePanelStories).toHaveBeenCalledWith("Current", [
      movedStory,
    ]);

    let promise: Promise<Story> | null = null;
    await act(async () => {
      promise = result.current.movePanelMutation.mutateAsync({
        story,
        targetPanel: "Current" as PanelType,
        plan,
        ...moveSave(),
      });
    });
    if (!promise) {
      throw new Error("mutation promise was not created");
    }

    await expect(promise).resolves.toEqual(
      expect.objectContaining({
        status: "Unstarted",
        iterationId: CURRENT_ITERATION_ID,
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/projects/${PROJECT_ID}/iterations/${CURRENT_ITERATION_ID}/stories`,
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}`,
      expect.objectContaining({ method: "PATCH" }),
    );
  });

  it("rolls back optimistic panel move when request fails", async () => {
    const story = buildStory();
    const plan = planStoryMoveToPanel({
      story,
      targetPanel: "Current",
      currentIterationId: CURRENT_ITERATION_ID,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();
    const setError = vi.fn();
    const showToast = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (input: string | URL, init?: RequestInit): Promise<Response> => {
          const url = String(input);
          if (
            url ===
              `/api/projects/${PROJECT_ID}/iterations/${CURRENT_ITERATION_ID}/stories` &&
            init?.method === "POST"
          ) {
            return deferred.promise;
          }
          return new Response(JSON.stringify({ error: "not found" }), {
            status: 404,
          });
        },
      ),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError,
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    let mutationPromise: Promise<Story> | null = null;
    await act(async () => {
      mutationPromise = result.current.movePanelMutation.mutateAsync({
        story,
        targetPanel: "Current",
        plan,
        ...moveSave(),
      });
    });
    if (!mutationPromise) {
      throw new Error("mutation promise was not created");
    }
    deferred.resolve(
      new Response(JSON.stringify({ error: "move failed" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(mutationPromise).rejects.toBeInstanceOf(Error);
    await waitFor(() => {
      expect(panelQueries.restorePanelsSnapshot).toHaveBeenCalledTimes(1);
    });
    expect(setError).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("error", "move failed");
  });

  it("shows only toast for panel move conflict errors", async () => {
    const story = buildStory({
      storyPoint: null,
      type: "feature",
      status: "Started",
      iterationId: CURRENT_ITERATION_ID,
    });
    const plan = planStoryMoveToPanel({
      story,
      targetPanel: "Backlog",
      currentIterationId: CURRENT_ITERATION_ID,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();
    const setError = vi.fn();
    const showToast = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (input: string | URL, init?: RequestInit): Promise<Response> => {
          const url = String(input);
          if (
            url ===
              `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}` &&
            init?.method === "PATCH"
          ) {
            return deferred.promise;
          }
          return new Response(JSON.stringify({ error: "not found" }), {
            status: 404,
          });
        },
      ),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError,
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    let mutationPromise: Promise<Story> | null = null;
    await act(async () => {
      mutationPromise = result.current.movePanelMutation.mutateAsync({
        story,
        targetPanel: "Backlog",
        plan,
        ...moveSave(),
      });
    });
    if (!mutationPromise) {
      throw new Error("mutation promise was not created");
    }

    deferred.resolve(
      new Response(
        JSON.stringify({
          error:
            "Cannot change status to Started without an estimate. Please set a story point first.",
        }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    await expect(mutationPromise).rejects.toBeInstanceOf(Error);
    await waitFor(() => {
      expect(panelQueries.restorePanelsSnapshot).toHaveBeenCalledTimes(1);
    });
    expect(setError).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      "error",
      "Cannot change status to Started without an estimate. Please set a story point first.",
    );
  });

  it("applies optimistic delete immediately", async () => {
    const story = buildStory();
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL): Promise<Response> => {
        const url = String(input);
        if (
          url === `/api/projects/${PROJECT_ID}/stories/${story.storyNumber}`
        ) {
          return deferred.promise;
        }
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        });
      }),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError: vi.fn(),
          showToast: vi.fn(),
        }),
      { wrapper: createWrapper() },
    );

    let mutationPromise: Promise<void> | null = null;
    await act(async () => {
      mutationPromise = result.current.deleteStoryMutation.mutateAsync({
        story,
      });
    });
    if (!mutationPromise) {
      throw new Error("mutation promise was not created");
    }
    expect(panelQueries.removeStory).toHaveBeenCalledWith(story.id);

    deferred.resolve(new Response(null, { status: 204 }));
    await expect(mutationPromise).resolves.toBeUndefined();
  });

  it("rolls back optimistic bulk status when request fails", async () => {
    const story = buildStory();
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();
    const setError = vi.fn();
    const showToast = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL): Promise<Response> => {
        const url = String(input);
        if (url === `/api/projects/${PROJECT_ID}/stories/bulk-status`) {
          return deferred.promise;
        }
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        });
      }),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError,
          showToast,
        }),
      { wrapper: createWrapper() },
    );

    let mutationPromise: Promise<Story[]> | null = null;
    await act(async () => {
      mutationPromise = result.current.bulkStatusMutation.mutateAsync({
        storyIds: [story.id],
        stories: [story],
        status: "Started",
        currentIterationId: CURRENT_ITERATION_ID,
      });
    });
    if (!mutationPromise) {
      throw new Error("mutation promise was not created");
    }
    expect(panelQueries.applyStoriesUpdate).toHaveBeenCalledWith([
      expect.objectContaining({ id: story.id, status: "Started" }),
    ]);

    deferred.resolve(
      new Response(JSON.stringify({ error: "bulk status failed" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(mutationPromise).rejects.toBeInstanceOf(Error);
    expect(panelQueries.restorePanelsSnapshot).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith("bulk status failed");
    expect(showToast).toHaveBeenCalledWith(
      "error",
      "一括ステータス更新に失敗しました。再度お試しください。",
    );
  });

  it("applies optimistic bulk label immediately", async () => {
    const story = buildStory({
      labels: [{ id: "label-existing", name: "existing" }],
    });
    const deferred = deferredResponse();
    const panelQueries = createPanelQueriesMock();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL): Promise<Response> => {
        const url = String(input);
        if (url === `/api/projects/${PROJECT_ID}/stories/bulk-labels`) {
          return deferred.promise;
        }
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        });
      }),
    );

    const { result } = renderHook(
      () =>
        useStoryMutations({
          projectId: PROJECT_ID,
          panelQueries,
          notifySessionExpired: vi.fn(),
          setForbidden: vi.fn(),
          setError: vi.fn(),
          showToast: vi.fn(),
        }),
      { wrapper: createWrapper() },
    );

    let mutationPromise: Promise<Story[]> | null = null;
    await act(async () => {
      mutationPromise = result.current.bulkLabelMutation.mutateAsync({
        storyIds: [story.id],
        stories: [story],
        labelId: "label-urgent",
        labelName: "urgent",
      });
    });
    if (!mutationPromise) {
      throw new Error("mutation promise was not created");
    }

    expect(panelQueries.applyStoriesUpdate).toHaveBeenCalledWith([
      expect.objectContaining({
        id: story.id,
        labels: [
          { id: "label-existing", name: "existing" },
          { id: "label-urgent", name: "urgent" },
        ],
      }),
    ]);

    deferred.resolve(
      new Response(
        JSON.stringify({
          stories: [
            {
              ...story,
              labels: [
                { id: "label-existing", name: "existing" },
                { id: "label-urgent", name: "urgent" },
              ],
            },
          ],
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    await expect(mutationPromise).resolves.toEqual([
      expect.objectContaining({
        labels: [
          { id: "label-existing", name: "existing" },
          { id: "label-urgent", name: "urgent" },
        ],
      }),
    ]);
  });
});
