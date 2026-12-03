import { expect, test } from "@playwright/test";
import {
  mockAuthMe,
  mockStoriesList,
  mockStoriesResponse,
  setThemeMode,
  themeVariants,
} from "./helpers";

for (const hasTouch of [false, true]) {
  test.describe(`Stories panel headers (${hasTouch ? "touch" : "mouse"})`, () => {
    test.use({ hasTouch });

    test("align Done with Current + Backlog and Icebox", async ({ page }) => {
      await mockAuthMe(page);
      await mockStoriesList(page);
      await page.addInitScript(() => {
        localStorage.setItem(
          "tatsumaki:panel-visibility",
          JSON.stringify({
            Done: true,
            Current: true,
            Backlog: true,
            Icebox: true,
          }),
        );
        localStorage.setItem(
          "tatsumaki:current-backlog-view-mode:github|user",
          JSON.stringify({ mode: "combined" }),
        );
      });

      await page.goto("/projects/project-1");
      const panels = ["Done", "CurrentBacklogCombined", "Icebox"];
      const headers = panels.map((panel) =>
        page.getByTestId(`panel-${panel}`).locator(":scope > header"),
      );
      const heights = await Promise.all(
        headers.map(async (header) => (await header.boundingBox())?.height),
      );
      expect(heights).toEqual(Array(3).fill(hasTouch ? 45 : 37));

      const addStory = headers[1].getByRole("button", {
        name: "+ ストーリーを追加",
      });
      await expect(addStory).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      if (hasTouch) {
        const target = (await addStory.boundingBox())!;
        expect(target.height).toBeGreaterThanOrEqual(44);
        expect(target.width).toBeGreaterThanOrEqual(44);
      }
      await addStory.press("Enter");
      await expect(
        page.getByRole("dialog", { name: "新規ストーリー作成" }),
      ).toBeVisible();
    });
  });
}

test("header stays recoverable when overflow is smaller than the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAuthMe(page);
  await mockStoriesList(page);
  await page.route("**/api/projects/project-1/stories?**", async (route) => {
    await route.fulfill({
      json: {
        stories: Array.from({ length: 6 }, (_, index) => ({
          ...mockStoriesResponse.stories[0],
          id: `short-story-${index}`,
          storyNumber: index + 1,
          title: `Short story ${index + 1}`,
          position: index,
        })),
      },
    });
  });
  await page.goto("/projects/project-1");
  const header = page.getByTestId("app-header-container");
  const panel = page.getByTestId("panel-scroll-Current");
  await expect(panel.getByText("Short story 1", { exact: true })).toBeVisible();

  const { content, panel: panelHeight } = await panel.evaluate((el) => {
    const { flex, height } = el.style;
    el.style.flex = "none";
    el.style.height = "0px";
    const content = el.scrollHeight;
    el.style.flex = flex;
    el.style.height = height;
    return { content, panel: el.clientHeight };
  });
  // Make the panel overflow by 30px, less than the 48px header.
  await page.setViewportSize({
    width: 1440,
    height: 900 - (panelHeight - (content - 30)),
  });
  await expect
    .poll(() => panel.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBe(30);

  await panel.hover();
  await page.mouse.wheel(0, 500);
  await page.mouse.wheel(0, 500);
  await expect(header).toHaveAttribute("data-hidden", "false");
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 320, height: 360 },
]) {
  test(`notification panel fits the viewport (${viewport.width}x${viewport.height})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await mockAuthMe(page);
    await mockStoriesList(page);
    await page.route("**/api/auth/me/notifications?**", async (route) => {
      await route.fulfill({
        json: {
          notifications: Array.from({ length: 20 }, (_, index) => ({
            id: `activity:${index}`,
            projectId: "project-1",
            kind: "status_changed",
            storyId: "story-1",
            storyTitle: "LongStoryTitle".repeat(10),
            invitationId: null,
            actorUserId: "user-2",
            actorName: "LongActorName".repeat(10),
            createdAt: "2026-04-25T09:00:00.000Z",
            message: "LongMessage".repeat(20),
            readAt: null,
          })),
          page: { nextCursor: null, hasNext: false },
        },
      });
    });
    await page.route("**/api/auth/me/notifications/read", async (route) => {
      await route.fulfill({ json: { updatedCount: 20 } });
    });
    await page.goto("/projects/project-1");
    await page.getByRole("button", { name: "通知", exact: true }).click();

    const dialog = page.getByRole("dialog", { name: "通知" });
    const list = dialog.getByRole("list");
    await expect(list.getByRole("listitem")).toHaveCount(20);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
      0,
    );
    const lastLink = list.getByRole("link").last();
    await lastLink.scrollIntoViewIfNeeded();
    await expect(lastLink).toBeInViewport();
    await expect(
      dialog.getByRole("button", { name: "閉じる" }),
    ).toBeInViewport();
  });
}

for (const theme of themeVariants) {
  for (const width of [1440, 390]) {
    test(`compact header scrolling (${theme}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setThemeMode(page, theme);
      await mockAuthMe(page);
      await mockStoriesList(page);
      await page.route(
        "**/api/projects/project-1/stories?**",
        async (route) => {
          await route.fulfill({
            json: {
              stories: Array.from({ length: 60 }, (_, index) => ({
                ...mockStoriesResponse.stories[0],
                id: `header-story-${index}`,
                storyNumber: index + 1,
                title: `Header scroll story ${index + 1}`,
                position: index,
              })),
            },
          });
        },
      );
      await page.goto("/projects/project-1");
      const header = page.getByTestId("app-header-container");
      const panel = page.getByTestId(
        width === 390 ? "panel-scroll-Backlog" : "panel-scroll-Current",
      );
      await expect(
        panel.getByText("Header scroll story 1", { exact: true }),
      ).toBeVisible();
      const home = page.getByRole("link", { name: "tatsumaki", exact: true });
      const notification = page.getByRole("button", {
        name: "通知",
        exact: true,
      });
      const account = page.getByRole("button", {
        name: "ユーザーメニュー",
        exact: true,
      });
      await expect(home).toBeVisible();
      await expect(notification).toBeVisible();
      await expect(account).toBeVisible();
      await expect(
        page.getByTestId("app-header").getByText("tatsumaki", { exact: true }),
      ).toHaveCount(0);
      const homeBox = await home.boundingBox();
      const accountBox = await account.boundingBox();
      expect(homeBox!.x).toBeLessThan(20);
      expect(accountBox!.x + accountBox!.width).toBeGreaterThan(width - 20);
      await expect.soft(page).toHaveScreenshot(`header-${width}-${theme}.png`);

      await panel.hover();
      await page.mouse.wheel(0, 500);
      await expect(header).toHaveAttribute("data-hidden", "true");
      await expect
        .poll(async () => (await header.boundingBox())!.height)
        .toBe(0);
      await expect
        .soft(page)
        .toHaveScreenshot(`header-hidden-${width}-${theme}.png`);
      await page.mouse.wheel(0, -120);
      await expect(header).toHaveAttribute("data-hidden", "false");
      await expect(home).toBeInViewport();

      // A clamped scroll at the bottom must not reopen the collapsing header.
      await page.mouse.wheel(0, 10000);
      await expect(header).toHaveAttribute("data-hidden", "true");
      await expect
        .poll(async () => (await header.boundingBox())!.height)
        .toBe(0);
      await page.mouse.wheel(0, -10000);
      await expect(header).toHaveAttribute("data-hidden", "false");
      await expect
        .poll(async () => await panel.evaluate((el) => el.scrollTop))
        .toBe(0);

      await notification.click();
      await expect(page.getByRole("dialog", { name: "通知" })).toBeVisible();
      await page.keyboard.press("Escape");
      await account.click();
      await expect(
        page.getByRole("menuitem", { name: "ログアウト" }),
      ).toBeVisible();
    });
  }
}
