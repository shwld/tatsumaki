/** What a user does on the screen, which is in Japanese by default. */
import { expect, type Screen } from "e2e";
import type { Browser } from "@e2e-dev/web";
import type { App } from "e2e";

export const WELCOME = "tatsumaki へようこそ";
export const CLI = "tm（CLI）からの利用";
export const READ = "ストーリーの読み取り";
export const WRITE = "ストーリーの書き込み";

type Page = { app: App; screen: Screen; browser: Browser };

/** Accepts the terms on the screen a user sees first. */
export const register = async ({ app, screen }: Page) => {
  await app.open("/");
  await screen
    .getByRole("checkbox", "利用規約とプライバシーポリシーに同意します")
    .check();
  await screen.getByRole("button", "利用を開始する").tap();
  await expect(screen.getByRole("heading", WELCOME)).toHaveCount(0);
};

/** Creates a project, opens it, and returns its id. */
export const createProject = async (
  { app, screen, browser }: Page,
  name: string,
) => {
  await app.open("/projects/new");
  await screen.getByRole("textbox", "プロジェクト名").fill(name);
  await screen.getByRole("button", "プロジェクトを作成").tap();
  await screen.getByRole("link", name).tap();
  await browser.waitForURL(/\/projects\/[0-9A-Z]{26}$/);
  return new URL(await browser.url()).pathname.split("/")[2];
};

/** Issues a key on the API key screen, and returns the one-time value. */
export const issueKey = async (
  { screen }: Page,
  name: string,
  permissions: string[],
) => {
  const boxes = screen.getByRole("group", "権限");
  await expect(boxes).toBeVisible();
  for (const box of await boxes.getByRole("checkbox").all()) {
    await box.uncheck();
  }
  for (const permission of permissions) {
    await boxes.getByRole("checkbox", permission).check();
  }
  await screen.getByRole("textbox", "キー名").fill(name);
  await screen.getByRole("button", "発行").tap();
  const value = screen.getByText(/^sk_[0-9a-f]{64}$/);
  await expect(value).toBeVisible();
  return (await value.textContent()) as string;
};
