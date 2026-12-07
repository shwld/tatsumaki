import { afterEach, describe, expect, it } from "vitest";
import { PANEL_LABELS, PANEL_TYPES } from "./panel-visibility";

describe("PANEL_TYPES", () => {
  it("contains all four panels", () => {
    expect(PANEL_TYPES).toEqual(["Done", "Current", "Backlog", "Icebox"]);
  });
});

describe("PANEL_LABELS", () => {
  it("maps all panel types to labels", () => {
    for (const panel of PANEL_TYPES) {
      expect(typeof PANEL_LABELS[panel]).toBe("string");
    }
  });
});

describe("usePanelVisibility persistence", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("loads default visibility when localStorage is empty", async () => {
    const { renderHook } = await import("@testing-library/react");
    const { usePanelVisibility } = await import("./panel-visibility");

    const { result } = renderHook(() => usePanelVisibility());
    expect(result.current.visibility.Current).toBe(true);
    expect(result.current.visibility.Backlog).toBe(true);
    expect(result.current.visibility.Done).toBe(false);
    expect(result.current.visibility.Icebox).toBe(false);
  });

  it("toggles panel visibility and persists to localStorage", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { usePanelVisibility } = await import("./panel-visibility");

    const { result } = renderHook(() => usePanelVisibility());

    act(() => {
      result.current.togglePanel("Done");
    });

    expect(result.current.visibility.Done).toBe(true);
    expect(localStorage.getItem("tatsumaki:panel-visibility")).toContain(
      '"Done":true',
    );
  });

  it("returns visible panels only", async () => {
    const { renderHook } = await import("@testing-library/react");
    const { usePanelVisibility } = await import("./panel-visibility");

    const { result } = renderHook(() => usePanelVisibility());
    expect(result.current.visiblePanels).toEqual(["Current", "Backlog"]);
  });
});

describe("useShowStoryLabels persistence", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("defaults to off, toggles, and persists", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { useShowStoryLabels } = await import("./panel-visibility");

    const first = renderHook(() => useShowStoryLabels());
    expect(first.result.current.showLabels).toBe(false);

    act(() => {
      first.result.current.toggleShowLabels();
    });
    expect(first.result.current.showLabels).toBe(true);

    const second = renderHook(() => useShowStoryLabels());
    expect(second.result.current.showLabels).toBe(true);
  });
});

describe("usePanelVisibility panel order", () => {
  afterEach(() => {
    localStorage.clear();
  });

  const renderPanelHook = async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { usePanelVisibility } = await import("./panel-visibility");
    return { act, ...renderHook(() => usePanelVisibility()) };
  };

  it("saves a shifted order, restores it, and keeps visibility", async () => {
    const first = await renderPanelHook();
    first.act(() => first.result.current.shiftPanel("Backlog", -1));

    const second = await renderPanelHook();
    expect(second.result.current.panelOrder).toEqual([
      "Done",
      "Backlog",
      "Current",
      "Icebox",
    ]);
    expect(second.result.current.visiblePanels).toEqual(["Backlog", "Current"]);
    expect(localStorage.getItem("tatsumaki:panel-visibility")).toBeNull();
  });

  it("ignores a shift past either end", async () => {
    const { result, act } = await renderPanelHook();
    act(() => result.current.shiftPanel("Done", -1));
    act(() => result.current.shiftPanel("Icebox", 1));

    expect(result.current.panelOrder).toEqual([...PANEL_TYPES]);
    expect(localStorage.getItem("tatsumaki:panel-order")).toBeNull();
  });

  it.each([
    "not json",
    "{}",
    '["Done","Current","Backlog"]',
    '["Done","Done","Backlog","Icebox"]',
    '["Done","Current","Backlog","Icebox","Done"]',
  ])("falls back to the default order for %s", async (saved) => {
    localStorage.setItem("tatsumaki:panel-order", saved);
    const { result } = await renderPanelHook();

    expect(result.current.panelOrder).toEqual([...PANEL_TYPES]);
  });

  it("keeps a hidden panel's position when it is shown again", async () => {
    localStorage.setItem(
      "tatsumaki:panel-order",
      '["Icebox","Backlog","Done","Current"]',
    );
    const { result, act } = await renderPanelHook();
    act(() => result.current.togglePanel("Icebox"));

    expect(result.current.visiblePanels).toEqual([
      "Icebox",
      "Backlog",
      "Current",
    ]);
  });

  it.each([
    [["Done"], ["Backlog"], ["Current", "Backlog", "Done", "Icebox"]],
    [["Icebox"], ["Current"], ["Done", "Icebox", "Current", "Backlog"]],
    [
      ["Current", "Backlog"],
      ["Icebox"],
      ["Done", "Icebox", "Current", "Backlog"],
    ],
    [["Done"], ["Done"], ["Done", "Current", "Backlog", "Icebox"]],
  ] as const)("places %j at %j", async (moving, target, expected) => {
    const { result, act } = await renderPanelHook();
    act(() => result.current.placePanels(moving, target));

    expect(result.current.panelOrder).toEqual(expected);
  });
});
