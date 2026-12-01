import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoryPanel } from "./story-panel";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { ToastProvider } from "../contexts/toast-context";
import { StoryDragProvider } from "../contexts/story-drag-context";

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    useDroppable: (args: Parameters<typeof actual.useDroppable>[0]) => ({
      ...actual.useDroppable(args),
      isOver: String(args.id).startsWith("drop-zone-group:"),
    }),
  };
});

describe("StoryPanel group header drop label", () => {
  it("is overlaid so that showing it does not move the drop targets", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthErrorProvider>
          <ToastProvider>
            <DndContext>
              <StoryDragProvider
                value={{
                  activeStoryId: "other",
                  overId: null,
                  allowed: true,
                  sourcePanel: "Icebox",
                  targetPanel: "Backlog",
                }}
              >
                <StoryPanel
                  panelType="Backlog"
                  sortable
                  stories={[
                    {
                      __typename: "Story",
                      id: "s1",
                      projectId: "p1",
                      storyNumber: 1,
                      title: "Test Story",
                      type: "feature",
                      status: "Unstarted",
                      storyPoint: 3,
                      position: 1,
                      isIcebox: false,
                      iterationId: null,
                      labels: [],
                      description: "",
                      requesterId: null,
                      releaseDate: null,
                      ownerIds: [],
                      createdAt: "2024-01-01",
                      updatedAt: "2024-01-01",
                      statusChangedAt: "2024-01-01",
                      isBlocked: false,
                      isBlocking: false,
                    },
                  ]}
                />
              </StoryDragProvider>
            </DndContext>
          </ToastProvider>
        </AuthErrorProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("drop-group-label")).toHaveClass("absolute");
  });
});
