import { expect, test } from "@playwright/test";
import { mockAuthMe, mockStoriesList } from "./helpers";

// 閉じるアニメーション中は前のパネルのフォームが残る。jsdom では再現しないのでブラウザで確認する。
test("Enter submits the add form after switching panels", async ({ page }) => {
  await mockAuthMe(page);
  await mockStoriesList(page);
  const posts: string[] = [];
  await page.route("**/api/projects/project-1/stories**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    posts.push(route.request().postData() ?? "");
    return route.fulfill({ status: 500, json: {} });
  });
  await page.goto("/projects/project-1");

  const addButtons = page.getByRole("button", {
    name: /^(Add story|ストーリーを追加)$/,
  });
  const titleField = page.getByRole("dialog").locator("textarea");

  await addButtons.nth(0).click();
  await expect(titleField).toBeFocused();
  await addButtons.nth(1).click();
  // 前のフォームが unmount されてから Enter を押す。
  await expect(titleField).toHaveCount(1);
  await titleField.fill("Switched panel story");
  await titleField.press("Enter");

  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toContain("Switched panel story");
});
