import { render } from "@testing-library/react";
import { createElement, useLayoutEffect, useMemo } from "react";
import { describe, expect, it, vi } from "vitest";
import { useKeyboardShortcuts } from "./use-keyboard-shortcuts";

function Harness({
  action,
  pressOnCommit,
}: {
  action: () => void;
  pressOnCommit: boolean;
}) {
  useKeyboardShortcuts(
    useMemo(() => [{ key: "b", description: "b", action }], [action]),
  );
  // Runs before passive effects, like a key press right after the screen changes.
  useLayoutEffect(() => {
    if (pressOnCommit) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "b" }));
    }
  }, [pressOnCommit]);
  return null;
}

describe("useKeyboardShortcuts", () => {
  it("uses the new shortcuts as soon as they are rendered", () => {
    const previous = vi.fn();
    const next = vi.fn();
    const { rerender } = render(
      createElement(Harness, { action: previous, pressOnCommit: false }),
    );

    rerender(createElement(Harness, { action: next, pressOnCommit: true }));

    expect(previous).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });
});
