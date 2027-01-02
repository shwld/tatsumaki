import { expect, type Page, test } from "@playwright/test";
import { mockAuthMe } from "./helpers";

// As many and as long as a story may keep.
const longUrl = (n: number) =>
  `https://github.com/acme/app/pull/${n}?q=`.padEnd(2000, "a");

const story = (storyNumber: number, urls: string[]) => ({
  id: `story-${storyNumber}`,
  projectId: "project-1",
  storyNumber,
  title: `Story ${storyNumber}`,
  status: "Delivered",
  statusChangedAt: "2026-06-04 00:00:00",
  isAssignedToMe: false,
  reviewUrls: urls.map((url) => ({ type: "github", url })),
  lastActivity: null,
});

async function openDashboard(page: Page, stories: unknown[]) {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthMe(page);
  await page.route("**/api/agent-dashboard", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        projects: [
          {
            id: "project-1",
            name: "Alpha Project",
            role: "owner",
            counts: {
              Started: 0,
              Finished: 0,
              Delivered: stories.length,
              Rejected: 0,
            },
          },
        ],
        stories,
        decisions: [],
      }),
    });
  });
  await page.goto("/agent-dashboard");
}

test("every review URL can be scrolled to and opened on a phone", async ({
  page,
}) => {
  const urls = Array.from({ length: 10 }, (_, i) => longUrl(i + 1));
  await openDashboard(page, [story(1, urls)]);
  await page.getByRole("button", { name: /10/ }).click();

  const last = page.getByRole("dialog").getByRole("link").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  // Fails if something covers or clips the link where it would be pressed.
  await last.click({ trial: true });
});

test("the hint of a row at the bottom of the window stays inside it", async ({
  page,
}) => {
  const url = longUrl(1);
  await openDashboard(
    page,
    Array.from({ length: 30 }, (_, i) => story(i + 1, [url])),
  );
  const link = page.locator(`a[href="${url}"]`).last();
  await link.focus();

  const hint = page.locator("body > span[aria-hidden='true']");
  await expect(hint).toBeVisible();
  const box = await hint.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});
