import { expect } from "e2e";
import { test } from "../support/fixtures.ts";
import {
  CLI,
  createProject,
  issueKey,
  READ,
  register,
  WELCOME,
  WRITE,
} from "../support/flows.ts";

test("a new user registers, then works on a story from the web and tm", {
  timeout: 180_000,
}, async ({ app, screen, browser, newcomer, tm }) => {
  const page = { app, screen, browser };
  let projectId = "";
  let apiKey = "";

  await test.step("registration comes first", async () => {
    await app.open("/");
    await expect(screen.getByRole("heading", WELCOME)).toBeVisible();
    await expect(
      screen.getByText(`ログイン中のアカウント: ${newcomer.email}`),
    ).toBeVisible();
  });

  await test.step("accept the terms and register", () => register(page));

  await test.step("create the first project", async () => {
    projectId = await createProject(page, "first project");
  });

  await test.step("add the first story", async () => {
    // A new project has no current iteration, so Current refuses new stories.
    await screen
      .getByTestId("panel-Backlog")
      .getByRole("button", "ストーリーを追加")
      .tap();
    const dialog = screen.getByRole("dialog", "新規ストーリー作成");
    await dialog
      .getByRole("textbox", "新規ストーリータイトル")
      .fill("written on the web");
    // The list shows the story before the server has saved it.
    await Promise.all([
      browser.waitForResponse({ method: "POST", url: /\/stories$/ }),
      dialog.getByRole("button", "作成").tap(),
    ]);
  });

  await test.step("issue an API key from the project settings", async () => {
    await screen.getByRole("link", "設定").tap();
    await screen.getByRole("link", "APIキー管理を開く").tap();
    apiKey = await issueKey(page, "my tm", [CLI, READ, WRITE]);
  });

  await test.step("read and update the story with tm", async () => {
    const listed = await tm(apiKey, "story", "list", "--project", projectId);
    expect(listed.stdout).toContain("written on the web");
    const updated = await tm(
      apiKey,
      "story",
      "update",
      "--project",
      projectId,
      "1",
      "--title",
      "renamed from tm",
    );
    expect(updated.code).toBe(0);
  });

  await test.step("see the change from tm on the web", async () => {
    await app.open(`/projects/${projectId}`);
    await expect(screen.getByText("renamed from tm").first()).toBeVisible();
  });
});
