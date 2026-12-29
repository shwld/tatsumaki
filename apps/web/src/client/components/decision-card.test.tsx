import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PendingDecision } from "../../domain/repositories/story-decision-repository";
import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { DecisionCard } from "./decision-card";

const DECISION: PendingDecision = {
  number: 1,
  projectId: "own",
  storyId: "story-1",
  storyNumber: 1,
  storyTitle: "Story",
  storyStatus: "Started",
  isAssignedToMe: false,
  status: "open",
  question: "Which color?",
  context: "A **bold** note",
  components: [
    {
      type: "choice",
      id: "color",
      label: "Color",
      multiple: false,
      required: true,
      options: [
        {
          id: "blue",
          label: "Blue",
          description: "Calm",
          recommended: true,
        },
        { id: "red", label: "Red", description: null, recommended: false },
      ],
      allowOther: true,
    },
    {
      type: "choice",
      id: "parts",
      label: "Parts",
      multiple: true,
      required: false,
      options: [
        { id: "a", label: "Header", description: null, recommended: false },
      ],
      allowOther: false,
    },
    {
      type: "text",
      id: "note",
      label: "Note",
      required: true,
      multiline: true,
      maxLength: 100,
    },
  ],
  answer: null,
  agentName: "claude-code",
  acknowledgedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const ANSWERED: PendingDecision = {
  ...DECISION,
  status: "answered",
  answer: {
    values: {
      color: { selected: ["red"], other: null },
      parts: { selected: [], other: null },
      note: "kept",
    },
    answeredBy: { userId: "me", name: "me" },
    answeredAt: "2026-01-02T00:00:00.000Z",
    revision: 1,
  },
};

const queryClient = new QueryClient();

const card = (decision: PendingDecision, canAnswer = true) => (
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <DecisionCard decision={decision} canAnswer={canAnswer} />
    </ToastProvider>
  </QueryClientProvider>
);

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "回答を保存" }));
const note = () => screen.getByRole("textbox", { name: "Note" });

describe("DecisionCard", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({}),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("draws every part and marks the recommended option", () => {
    render(card(DECISION));

    expect(screen.getByText("Which color?")).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(
      screen.getByRole("radio", { name: /Blue（推奨）Calm/ }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Header" }),
    ).toBeInTheDocument();
    expect(note().tagName).toBe("TEXTAREA");
  });

  it("asks for the required parts before saving", () => {
    render(card(DECISION));
    save();

    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the other text in place of an option", async () => {
    render(card(DECISION));
    fireEvent.click(screen.getByRole("radio", { name: /Blue/ }));
    fireEvent.click(screen.getByRole("radio", { name: "その他" }));
    fireEvent.change(
      screen.getByRole("textbox", { name: "Color のその他の内容" }),
      { target: { value: "mint" } },
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Header" }));
    fireEvent.change(note(), { target: { value: "ok" } });
    save();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/projects/own/decisions/1/answer",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            values: {
              color: { selected: [], other: "mint" },
              parts: { selected: ["a"], other: null },
              note: "ok",
            },
          }),
        }),
      );
    });
  });

  it("keeps what was typed when the decision is loaded again", () => {
    const { rerender } = render(card(DECISION));
    fireEvent.change(note(), { target: { value: "half" } });
    rerender(card({ ...ANSWERED }));

    expect(note()).toHaveValue("half");
  });

  it("shows a saved answer as not yet received", () => {
    render(card(ANSWERED));

    expect(screen.getByRole("status")).toHaveTextContent(
      "回答済み・エージェント未受信",
    );
    expect(screen.getByRole("radio", { name: "Red" })).toBeChecked();
    expect(note()).toHaveValue("kept");
  });

  it("cannot be answered without permission", () => {
    render(card(DECISION, false));

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(note()).toBeDisabled();
  });
});
