import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoadingSkeleton, SkeletonList } from "./loading-skeleton";

describe("LoadingSkeleton", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fills an already mounted live region and hides the shapes", () => {
    vi.useFakeTimers();
    render(
      <LoadingSkeleton label="読み込み中...">
        <SkeletonList />
      </LoadingSkeleton>,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("");
    expect(screen.getByTestId("skeleton-shape")).toHaveAttribute(
      "aria-hidden",
      "true",
    );

    act(() => {
      vi.runAllTimers();
    });

    expect(status).toHaveTextContent("読み込み中...");
  });
});
