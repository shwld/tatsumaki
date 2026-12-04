import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EXPECTED } from "./support/browser";
import {
  createProject,
  issuePreviewToken,
  publishSite,
  readFixtureDirectory,
} from "./support/server";
import { installParentRoutes, parentUrl } from "./support/parent";

/**
 * ADR-0012: the artifact is served from another site, so a busy loop in it
 * must not freeze the page that embeds it. ADR-0010 measured a ~3s freeze
 * when both were the same site. Engines without site isolation still freeze.
 */
const BUSY_LOOP_MS = 3000;
const MAX_PARENT_DELAY_MS = 1000;

test("how an artifact busy loop affects the embedding page", async ({
  page,
  browserName,
}, testInfo) => {
  const projectId = await createProject("sandbox main thread");
  const files = readFixtureDirectory(
    path.join(__dirname, "fixtures/probes"),
  ).filter((file) => file.path === "block.html");
  const { artifactId } = await publishSite(projectId, files, {
    title: "busy loop",
    entrypoint: "block.html",
  });
  await installParentRoutes(page);
  const token = await issuePreviewToken(projectId, artifactId, 1);
  // "load" is not awaited: Firefox with site isolation never reports it for
  // the other process's frame to Playwright.
  await page.goto(
    parentUrl({ src: token.contentUrl, sandbox: "allow-scripts" }),
    { waitUntil: "commit" },
  );

  type Message = { ready?: boolean; spunFor?: number };
  const messages = () =>
    page.evaluate(
      () => (window as unknown as { __messages: Message[] }).__messages,
    );
  const messageSamples = () =>
    page.evaluate(
      () =>
        (window as unknown as { __messageSamples: number[] }).__messageSamples,
    );
  const maxDelay = () =>
    page.evaluate(
      () =>
        (window as unknown as { __jitter: { max: number; samples: number } })
          .__jitter,
    );
  const resetDelay = () =>
    page.evaluate(() =>
      (window as unknown as { __resetJitter: () => void }).__resetJitter(),
    );

  await page.waitForFunction(() => document.querySelector("iframe") !== null);
  await expect.poll(async () => (await messages())[0]?.ready).toBe(true);

  await resetDelay();
  await page.waitForTimeout(1000);
  const idle = await maxDelay();

  // Reset and start in one task, so the loop cannot fall outside the sample.
  await page.evaluate(() => {
    (window as unknown as { __resetJitter: () => void }).__resetJitter();
    document.querySelector("iframe")?.contentWindow?.postMessage("spin", "*");
  });
  await expect.poll(async () => (await messages()).length).toBe(2);
  const samplesAtReply = (await messageSamples())[1] ?? 0;
  await expect
    .poll(async () => (await maxDelay()).samples)
    .toBeGreaterThan(samplesAtReply);
  const spinning = await maxDelay();
  const message = (await messages())[1];

  const report = {
    browser: browserName,
    headless: true,
    busyLoopMs: BUSY_LOOP_MS,
    embeddingPageMaxTimerDelayMs: {
      idle: Math.round(idle.max),
      withBusyLoop: Math.round(spinning.max),
    },
  };
  console.log(`main thread measurement: ${JSON.stringify(report)}`);
  mkdirSync("test-results", { recursive: true });
  writeFileSync(
    `test-results/artifact-sandbox-main-thread-${browserName}.json`,
    JSON.stringify(report, null, 2),
  );
  testInfo.annotations.push({
    type: "main-thread",
    description: JSON.stringify(report),
  });

  expect(idle.samples).toBeGreaterThan(10);
  expect(idle.max).toBeLessThan(500);
  // The loop ran for 3s; a frozen parent would report about that delay.
  expect(message?.spunFor).toBeGreaterThanOrEqual(BUSY_LOOP_MS);
  expect(spinning.samples).toBeGreaterThan(samplesAtReply);
  if (EXPECTED[browserName].separatesContentProcess) {
    expect(spinning.max).toBeLessThan(MAX_PARENT_DELAY_MS);
  } else {
    expect(spinning.max).toBeGreaterThanOrEqual(MAX_PARENT_DELAY_MS);
  }
});
