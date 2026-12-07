import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryMultiPanelFetchMock } from "../test/story-multi-panel/fetch-mock-builder";
import { renderStoryMultiPanel } from "../test/story-multi-panel/render-harness";

const setWidth = (value: number) => {
  Object.defineProperty(window, "innerWidth", {
    value,
    writable: true,
    configurable: true,
  });
  window.dispatchEvent(new Event("resize"));
};

const panelIds = () =>
  Array.from(
    screen
      .getByTestId("panel-container")
      .querySelectorAll("section[data-testid^='panel-']"),
    (element) => element.getAttribute("data-testid")?.replace("panel-", ""),
  );

const tabLabels = () =>
  Array.from(
    screen
      .getByTestId("panel-tabs")
      .querySelectorAll("[data-testid^='panel-tab-']"),
    (element) => element.textContent,
  );

const dragHeader = (source: string, target: string) => {
  const dataTransfer = { setData: vi.fn(), effectAllowed: "" };
  const header = screen.getByTestId(`panel-${source}`).querySelector("header");
  if (!header) throw new Error("header not found");
  fireEvent.dragStart(header, { dataTransfer });
  fireEvent.dragOver(screen.getByTestId(`panel-${target}`), { dataTransfer });
  fireEvent.drop(screen.getByTestId(`panel-${target}`), { dataTransfer });
};

const render = async (width: number) => {
  vi.stubGlobal("fetch", createStoryMultiPanelFetchMock());
  setWidth(width);
  const view = renderStoryMultiPanel();
  await screen.findByText("Backlog story");
  return view;
};

const showAllPanels = () =>
  localStorage.setItem(
    "tatsumaki:panel-visibility",
    JSON.stringify({
      Done: true,
      Current: true,
      Backlog: true,
      Icebox: true,
    }),
  );

describe("StoryMultiPanelScreen panel order", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    setWidth(1024);
  });

  it("reorders panels from the settings menu by keyboard and restores the order", async () => {
    const user = userEvent.setup();
    const view = await render(1280);
    expect(panelIds()).toEqual(["Current", "Backlog"]);

    screen.getByTestId("panel-actions-toggle").focus();
    await user.keyboard("{Enter}");
    const moveUp = screen.getByRole("menuitem", {
      name: "Backlog を前へ移動",
    });
    moveUp.focus();
    await user.keyboard("{Enter}");

    expect(panelIds()).toEqual(["Backlog", "Current"]);
    expect(moveUp).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(moveUp).toHaveFocus();
    expect(moveUp).toHaveAttribute("aria-disabled", "true");

    view.unmount();
    await render(1280);
    expect(panelIds()).toEqual(["Backlog", "Current"]);
  });

  it("reorders the mobile tabs from the mobile menu", async () => {
    showAllPanels();
    await render(500);
    expect(tabLabels()).toEqual(["Done", "Current", "Backlog", "Icebox"]);

    await userEvent.click(screen.getByTestId("mobile-sub-header-menu-toggle"));
    await userEvent.click(screen.getByTestId("panel-move-up-Icebox"));

    expect(tabLabels()).toEqual(["Done", "Current", "Icebox", "Backlog"]);
    expect(screen.getByTestId("mobile-sub-header-menu")).toBeInTheDocument();
  });

  it("shows the combined panel at the earlier saved position and splits back", async () => {
    showAllPanels();
    localStorage.setItem(
      "tatsumaki:panel-order",
      '["Backlog","Icebox","Current","Done"]',
    );
    await render(1280);
    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Current と Backlog を結合" }),
    );
    expect(panelIds()).toEqual(["CurrentBacklogCombined", "Icebox", "Done"]);

    await userEvent.click(screen.getByTestId("panel-actions-toggle"));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Current と Backlog を分割" }),
    );
    expect(panelIds()).toEqual(["Backlog", "Icebox", "Current", "Done"]);
  });

  it("reorders panels by dragging a panel header", async () => {
    showAllPanels();
    await render(1280);

    dragHeader("Icebox", "Done");

    expect(panelIds()).toEqual(["Icebox", "Done", "Current", "Backlog"]);
  });
});
