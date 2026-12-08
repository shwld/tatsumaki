import { expect, type Locator, test } from "@playwright/test";
import {
  mockAuthMe,
  mockStoriesList,
  mockStoriesResponse,
  setThemeMode,
  themeVariants,
} from "./helpers";

const STATUSES = [
  "Unstarted",
  "Started",
  "Finished",
  "Delivered",
  "Rejected",
  "Accepted",
] as const;

const stories = STATUSES.map((status, index) => ({
  ...mockStoriesResponse.stories[0]!,
  id: `story-tone-${status}`,
  storyNumber: index + 1,
  title: `${status} tone story`,
  status,
  position: index + 1,
}));

type Rgb = [number, number, number];

async function computedColor(
  locator: Locator,
  property: "background-color" | "border-top-color" | "color",
): Promise<Rgb> {
  return locator.evaluate((element, name) => {
    const context = document.createElement("canvas").getContext("2d")!;
    context.fillStyle = getComputedStyle(element).getPropertyValue(name);
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return [red!, green!, blue!] as [number, number, number];
  }, property);
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const luminance = (rgb: Rgb) => {
    const [red, green, blue] = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [light, dark] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a,
  );
  return (light! + 0.05) / (dark! + 0.05);
}

for (const theme of themeVariants) {
  test(`story cards are tinted by status (${theme})`, async ({ page }) => {
    await setThemeMode(page, theme);
    await mockAuthMe(page);
    await mockStoriesList(page);
    await page.route("**/api/projects/project-1/stories**", async (route) => {
      const url = new URL(route.request().url());
      if (!url.pathname.endsWith("/stories")) return route.fallback();
      const statuses = url.searchParams.get("statuses")?.split(",") ?? [];
      const items = url.searchParams.has("iterationId")
        ? stories.filter((story) => statuses.includes(story.status))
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
    await page.goto("/projects/project-1");

    const backgrounds = {} as Record<(typeof STATUSES)[number], Rgb>;
    for (const story of stories) {
      const card = page.getByTestId(`panel-story-${story.id}`);
      const toggle = card.getByRole("button", { expanded: false }).first();
      const header = card.locator(":scope > div").first();
      const title = card.getByText(story.title).first();
      await expect(card).toBeVisible();
      backgrounds[story.status] = await computedColor(card, "background-color");

      const expectReadable = async () => {
        const background = backgrounds[story.status];
        expect(await computedColor(card, "background-color")).toEqual(
          background,
        );
        expect(await computedColor(header, "background-color")).toEqual(
          background,
        );
        expect(await computedColor(card, "border-top-color")).not.toEqual(
          background,
        );
        expect(
          contrastRatio(await computedColor(title, "color"), background),
        ).toBeGreaterThanOrEqual(4.5);
      };
      await expectReadable();
      await toggle.press("Enter");
      await expect(
        card.getByRole("button", { expanded: true }).first(),
      ).toBeVisible();
      await expectReadable();
    }

    expect(backgrounds.Finished).toEqual(backgrounds.Delivered);
    expect(backgrounds.Rejected).toEqual(backgrounds.Delivered);
    expect(backgrounds.Finished).not.toEqual(backgrounds.Unstarted);
    const [pendingRed, , pendingBlue] = backgrounds.Finished;
    expect(pendingRed).toBeGreaterThan(pendingBlue);
    const [startedRed, , startedBlue] = backgrounds.Started;
    expect(startedBlue).toBeGreaterThan(startedRed);
    const [acceptedRed, acceptedGreen, acceptedBlue] = backgrounds.Accepted;
    expect(acceptedGreen).toBeGreaterThan(Math.max(acceptedRed, acceptedBlue));
  });
}
