import { expect, type Page, test } from "@playwright/test";
import {
  mockAuthMe,
  resolveSnapshotName,
  setThemeMode,
  themeVariants,
  type ThemeVariant,
} from "./helpers";

const story = (
  storyNumber: number,
  title: string,
  status: string,
  agentName: string | null,
) => ({
  id: `story-${storyNumber}`,
  projectId: "project-1",
  storyNumber,
  title,
  status,
  statusChangedAt: "2026-06-04 00:00:00",
  isAssignedToMe: false,
  lastActivity: {
    actorName: "user",
    agentName,
    apiKeyName: null,
    actorChannel: "web",
    createdAt: "2026-06-04T00:00:00.000Z",
    member: null,
  },
});

const mockDashboard = {
  projects: [
    {
      id: "project-1",
      name: "Alpha Project",
      role: "owner",
      counts: { Started: 1, Finished: 0, Delivered: 1, Rejected: 1 },
    },
    {
      id: "project-2",
      name: "Alpha Project Mobile",
      role: "owner",
      counts: { Started: 0, Finished: 0, Delivered: 1, Rejected: 0 },
    },
  ],
  stories: [
    {
      ...story(3, "Export the list as CSV", "Delivered", "claude-code"),
      reviewUrls: [
        { type: "github", url: "https://github.com/acme/app/pull/1" },
      ],
    },
    story(2, "Set up authentication", "Started", "codex"),
    story(1, "Fix backlog reordering bug", "Rejected", null),
    // Same number and title as above, in another project.
    {
      ...story(3, "Export the list as CSV", "Delivered", "codex"),
      id: "story-3-mobile",
      projectId: "project-2",
    },
  ],
  decisions: [
    {
      number: 1,
      projectId: "project-1",
      storyId: "story-2",
      storyNumber: 2,
      storyTitle: "Set up authentication",
      storyStatus: "Started",
      isAssignedToMe: false,
      status: "open",
      question: "Which sign-in method comes first?",
      context: "Both work with the current setup.",
      components: [
        {
          type: "choice",
          id: "method",
          label: "Method",
          multiple: false,
          required: true,
          allowOther: true,
          options: [
            {
              id: "google",
              label: "Google",
              description: "No passwords to keep",
              recommended: true,
            },
            {
              id: "email",
              label: "Email link",
              description: null,
              recommended: false,
            },
          ],
        },
        {
          type: "text",
          id: "note",
          label: "Note",
          required: false,
          multiline: true,
          maxLength: 2000,
        },
      ],
      answer: null,
      agentName: "codex",
      acknowledgedAt: null,
      createdAt: "2026-06-04T00:00:00.000Z",
      updatedAt: "2026-06-04T00:00:00.000Z",
    },
  ],
};

async function openDashboard(page: Page, theme: ThemeVariant) {
  await page.clock.setFixedTime(new Date("2026-06-05T00:00:00.000Z"));
  await setThemeMode(page, theme);
  await mockAuthMe(page);
  await page.route("**/api/agent-dashboard", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(mockDashboard),
    });
  });

  await page.goto("/agent-dashboard");
  await expect(
    page.getByRole("heading", { name: "エージェントダッシュボード" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "#3 Export the list as CSV" }),
  ).toHaveCount(2);
}

for (const theme of themeVariants) {
  test(`agent dashboard screen (${theme})`, async ({ page }) => {
    await openDashboard(page, theme);
    await expect(page).toHaveScreenshot(
      resolveSnapshotName("agent-dashboard.png", theme),
    );
  });

  test(`agent dashboard screen on mobile (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page, theme);
    await expect(page).toHaveScreenshot(
      resolveSnapshotName("agent-dashboard-mobile.png", theme),
    );
  });
}
