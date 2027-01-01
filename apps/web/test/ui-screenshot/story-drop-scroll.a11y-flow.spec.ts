import { expect, test } from "@playwright/test";
import { mockAuthMe, mockStoriesList, mockStoriesResponse } from "./helpers";

const stories = Array.from({ length: 60 }, (_, index) => ({
  ...mockStoriesResponse.stories[1]!,
  id: `story-scroll-${index + 1}`,
  storyNumber: index + 1,
  title: `Scroll story ${index + 1}`,
  position: index + 1,
}));

// dnd kit は着地の前に元のカードを画面内へ戻そうとする。jsdom では再現しない。
test("a drop far down a long list keeps the scroll position", async ({
  page,
}) => {
  await mockAuthMe(page);
  await mockStoriesList(page);
  await page.route("**/api/projects/project-1/stories**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      return route.fulfill({ json: { positions: [] } });
    }
    if (!url.pathname.endsWith("/stories")) return route.fallback();
    const items =
      url.searchParams.get("iterationDateScope") === "future" ? stories : [];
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
  await page.goto("/projects/project-1");
  // 並べ替えで行が詰まるときのブラウザのスクロール調整（1 行分）を止めて、ずれを厳密に見る。
  await page.addStyleTag({
    content: "* { overflow-anchor: none !important; }",
  });

  const card = page.getByTestId("panel-story-story-scroll-1");
  const scrollTop = () =>
    card.evaluate((element) => {
      let node = element.parentElement;
      while (node && node.scrollHeight <= node.clientHeight) {
        node = node.parentElement;
      }
      return node?.scrollTop ?? 0;
    });
  const handle = (await card
    .getByRole("button", { name: /^Reorder / })
    .boundingBox())!;
  const viewport = page.viewportSize()!;
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 5, viewport.height - 5, { steps: 15 });
  await expect.poll(scrollTop).toBeGreaterThan(viewport.height);
  await page.mouse.move(handle.x + 5, viewport.height / 2, { steps: 5 });
  await page.waitForTimeout(200);
  const before = await scrollTop();

  await page.mouse.up();
  await page.waitForTimeout(600);

  expect(Math.abs((await scrollTop()) - before)).toBeLessThan(5);
});
