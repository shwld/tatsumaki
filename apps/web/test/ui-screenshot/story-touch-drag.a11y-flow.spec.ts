import { devices, expect, type Page, test } from "@playwright/test";
import { mockAuthMe, mockStoriesList, mockStoriesResponse } from "./helpers";

const { defaultBrowserType: _, ...pixel } = devices["Pixel 7"];
test.use(pixel);

const stories = Array.from({ length: 20 }, (_, index) => ({
  ...mockStoriesResponse.stories[1]!,
  id: `story-touch-${index + 1}`,
  storyNumber: index + 1,
  title: `Touch story ${index + 1}`,
  position: index + 1,
}));

const currentStory = {
  ...mockStoriesResponse.stories[1]!,
  id: "story-touch-current",
  storyNumber: 100,
  title: "Touch story in Current",
  iterationId: "iter-current",
  position: 100,
};

type Point = { x: number; y: number };

/** A finger that rests on `from` before it moves, which Playwright has no API for. */
async function swipe(page: Page, from: Point, to: Point, holdMs: number) {
  const session = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", point?: Point) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point ? [point] : [],
    });
  await send("touchStart", from);
  await page.waitForTimeout(holdMs);
  for (let step = 1; step <= 10; step++) {
    await send("touchMove", {
      x: from.x + ((to.x - from.x) * step) / 10,
      y: from.y + ((to.y - from.y) * step) / 10,
    });
    await page.waitForTimeout(16);
  }
  await send("touchEnd");
  await session.detach();
}

async function openBacklog(page: Page) {
  await mockAuthMe(page);
  await mockStoriesList(page);
  const writes: { method: string; path: string; body: string | null }[] = [];
  await page.route("**/api/projects/project-1/stories**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push({
        method: request.method(),
        path: url.pathname,
        body: request.postData(),
      });
      return route.fulfill({ json: { ok: true, stories: [] } });
    }
    if (!url.pathname.endsWith("/stories")) return route.fallback();
    const items =
      url.searchParams.get("iterationDateScope") === "future"
        ? stories
        : url.searchParams.get("statuses")?.startsWith("Unstarted,")
          ? [currentStory]
          : [];
    return route.fulfill({
      json: {
        stories: items,
        pagination: {
          total: items.length,
          hasNext: false,
          nextOffset: null,
          summary: { totalPoints: 0, pointsByIterationId: {} },
        },
      },
    });
  });
  await page.route(
    "**/api/projects/project-1/iterations/*/stories",
    (route) => {
      writes.push({
        method: route.request().method(),
        path: new URL(route.request().url()).pathname,
        body: route.request().postData(),
      });
      return route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("/projects/project-1");
  await expect(page.getByTestId("panel-story-story-touch-1")).toBeVisible();
  return writes;
}

const center = async (page: Page, testId: string, handle: boolean) => {
  const card = page.getByTestId(testId);
  const target = handle
    ? card.getByRole("button", { name: /^Reorder / })
    : card.getByText(/^Touch story /);
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const titles = (page: Page) =>
  page.getByTestId(/^story-header-title-row-story-touch-/).allInnerTexts();

test("reorders a story by pressing and moving its handle", async ({ page }) => {
  const writes = await openBacklog(page);
  const from = await center(page, "panel-story-story-touch-1", true);
  const target = await center(page, "panel-story-story-touch-3", true);

  await swipe(page, from, { x: from.x, y: target.y + 10 }, 400);

  await expect.poll(() => writes.length).toBeGreaterThan(0);
  await expect.poll(async () => (await titles(page))[0]).toContain("story 2");
});

test("scrolls the list when a finger moves outside the handle", async ({
  page,
}) => {
  const writes = await openBacklog(page);
  const from = await center(page, "panel-story-story-touch-4", false);
  const top = () =>
    page
      .getByTestId("panel-story-story-touch-4")
      .evaluate((element) => element.getBoundingClientRect().top);
  const before = await top();

  await swipe(page, from, { x: from.x, y: from.y - 200 }, 400);

  await expect.poll(top).toBeLessThan(before - 50);
  expect(writes).toEqual([]);
});

test("moves a story from Backlog to Current in the combined list", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "tatsumaki:current-backlog-view-mode:github|user",
      JSON.stringify({ mode: "combined" }),
    );
  });
  const writes = await openBacklog(page);
  const from = await center(page, "panel-story-story-touch-2", true);
  const target = await center(page, "panel-story-story-touch-current", true);

  await swipe(page, from, { x: from.x, y: target.y }, 400);

  await expect
    .poll(() => writes.map((write) => `${write.method} ${write.path}`))
    .toContain("POST /api/projects/project-1/iterations/iter-current/stories");
});
