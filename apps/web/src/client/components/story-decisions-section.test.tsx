import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { ToastProvider } from "../contexts/toast-context";
import { i18n } from "../i18n/config";
import { StoryDecisionsSection } from "./story-decisions-section";

const response = (projectId: string) => ({
  canAnswer: true,
  decisions: [
    {
      number: 1,
      projectId,
      status: "open",
      question: `Question of ${projectId}`,
      context: "",
      components: [
        {
          type: "text",
          id: "note",
          label: "Note",
          required: false,
          multiline: false,
          maxLength: 100,
        },
      ],
      answer: null,
    },
  ],
});

describe("StoryDecisionsSection", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
  });

  it("does not carry a draft to another project's decision of the same number", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity } },
    });
    for (const projectId of ["x", "y"]) {
      queryClient.setQueryData(
        ["story-decisions", projectId, 1],
        response(projectId),
      );
    }
    const section = (projectId: string) => (
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <StoryDecisionsSection projectId={projectId} storyNumber={1} />
        </ToastProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(section("x"));
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
      target: { value: "for x" },
    });

    rerender(section("y"));

    expect(screen.getByText("Question of y")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("");
  });

  it("folds an answered decision like the dashboard does", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity } },
    });
    const { canAnswer, decisions } = response("x");
    queryClient.setQueryData(["story-decisions", "x", 1], {
      canAnswer,
      decisions: [
        {
          ...decisions[0],
          status: "answered",
          answer: { values: { note: "kept" } },
        },
      ],
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <StoryDecisionsSection projectId="x" storyNumber={1} />
        </ToastProvider>
      </QueryClientProvider>,
    );

    const line = screen.getByRole("button", { expanded: false });
    expect(line).toHaveTextContent("kept");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    fireEvent.click(line);
    expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("kept");
  });
});
