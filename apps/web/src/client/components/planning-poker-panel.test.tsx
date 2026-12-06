import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../contexts/toast-context";
import type { PlanningPokerSession } from "../types/planning-poker";
import { PlanningPokerPanel } from "./planning-poker-panel";

function session(status: PlanningPokerSession["status"]): PlanningPokerSession {
  return {
    id: "s1",
    projectId: "p1",
    storyId: "st1",
    storyTitle: "Story",
    status,
    consensusPoint: null,
    createdBy: "u1",
    revealedAt: null,
    closedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    totalVotes: 0,
    myVotePoint: null,
    participants: [],
    votes: [],
  };
}

function renderPanel(status: PlanningPokerSession["status"]) {
  const setSession = vi.fn();
  render(
    <ToastProvider>
      <PlanningPokerPanel
        projectId="p1"
        storyId="st1"
        session={session(status)}
        setSession={setSession}
        loading={false}
        error={null}
        memberOptions={[]}
        onStoryApplied={vi.fn()}
      />
    </ToastProvider>,
  );
  return setSession;
}

describe("PlanningPokerPanel", () => {
  it("uses the shared compact button styles for vote, reveal and the point select", () => {
    renderPanel("Open");

    const vote = screen.getByRole("button", { name: "5" });
    expect(vote).toHaveClass("ui-button", "ui-button--secondary");
    expect(vote).toHaveClass("ui-button--compact");
    expect(screen.getByRole("button", { name: "Reveal" })).toHaveClass(
      "ui-button--secondary",
    );
    expect(screen.getByRole("combobox")).toHaveClass(
      "ui-field",
      "ui-hit-target",
    );
    expect(screen.getByRole("button", { name: "Apply" })).toHaveClass(
      "ui-button--primary",
    );
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("posts a vote when a point is clicked", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ session: session("Open") }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const setSession = renderPanel("Open");

    await userEvent.click(screen.getByRole("button", { name: "8" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ point: 8 });
    expect(setSession).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("shows Reset as secondary and enables Apply once revealed", () => {
    renderPanel("Revealed");

    expect(screen.getByRole("button", { name: "Reset" })).toHaveClass(
      "ui-button--secondary",
    );
    expect(screen.getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
  });
});
