import { expect, test } from "@playwright/test";
import { mockAuthMe } from "./helpers";

const story = {
  id: "story-1",
  projectId: "project-1",
  storyNumber: 1,
  title: "Export the list",
  status: "Delivered",
  statusRevision: 1,
  statusChangedAt: "2026-06-04 00:00:00",
  isAssignedToMe: false,
  lastActivity: null,
  type: "feature",
  description: "",
  labels: [],
  ownerIds: [],
  requesterId: null,
  storyPoint: 3,
  releaseDate: null,
  archivedAt: null,
  isBlocked: false,
  blockingStories: [],
  blockedStories: [],
};

test("a pane that covers a phone keeps the keyboard inside", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthMe(page);
  await page.route("**/api/projects/**", async (route) => {
    const url = route.request().url();
    const body = url.endsWith("/usage")
      ? { access: { kind: "available" }, role: "owner" }
      : url.endsWith("/stories/1")
        ? { story }
        : { timeline: [], decisions: [], attachments: [], stories: [] };
    await route.fulfill({ json: body });
  });
  await page.route("**/api/agent-dashboard", async (route) => {
    await route.fulfill({
      json: {
        projects: [
          {
            id: "project-1",
            name: "Alpha",
            role: "owner",
            counts: { Started: 0, Finished: 0, Delivered: 1, Rejected: 0 },
          },
        ],
        stories: [story],
        decisions: [],
      },
    });
  });
  await page.goto("/agent-dashboard");

  const row = page.getByRole("link", { name: "#1 Export the list" });
  await row.click();
  const pane = page.getByRole("dialog");
  await expect(pane.getByRole("textbox", { name: "タイトル" })).toBeEnabled();

  // Focus may leave for the browser's own controls, never for the page behind.
  const outside = () =>
    page.evaluate(() => {
      const active = document.activeElement;
      return Boolean(
        active &&
          active !== document.body &&
          !active.closest('[role="dialog"]'),
      );
    });
  await pane.focus();
  await page.keyboard.press("Shift+Tab");
  expect(await outside()).toBe(false);
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press("Tab");
    expect(await outside()).toBe(false);
  }

  await pane.getByRole("button", { name: "閉じる" }).press("Enter");
  await expect(pane).toHaveCount(0);
  await expect(row).toBeFocused();
});
