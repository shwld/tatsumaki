import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { STORY_STATUSES } from "../src/domain/entities/story";
import { resolveStorySection } from "../src/domain/entities/story-section";
import { createDb } from "../src/infrastructure/db/client";
import { D1StoryRepository } from "../src/infrastructure/db/repositories/d1-story-repository";
import { iterationsTable } from "../src/infrastructure/db/schema/iterations";
import { projectsTable } from "../src/infrastructure/db/schema/projects";
import { storiesTable } from "../src/infrastructure/db/schema/stories";
import { resetDatabase } from "./helpers/db";

const PROJECT_ID = "01JNMVQ8Q9Y6P5KH1XZ4V7C2TA";
const CURRENT_ITERATION_ID = "iteration-current";
const PAST_ITERATION_ID = "iteration-past";

type Row = {
  id: string;
  position: number;
  status?: string;
  statusChangedAt?: string;
  iterationId?: string | null;
  isIcebox?: boolean;
};

async function insertStories(rows: Row[]) {
  for (const [index, row] of rows.entries()) {
    await createDb(env.DB)
      .insert(storiesTable)
      .values({
        id: row.id,
        storyNumber: index + 1,
        projectId: PROJECT_ID,
        title: row.id,
        description: "-",
        type: "chore",
        status: row.status ?? "Unstarted",
        statusChangedAt: row.statusChangedAt ?? "2026-11-01 00:00:00",
        iterationId: row.iterationId ?? null,
        position: row.position,
        isIcebox: row.isIcebox ? 1 : 0,
      });
  }
}

async function panelOrder(currentIterationId: string | null, limit?: number) {
  const result = await new D1StoryRepository(env.DB).list({
    projectId: PROJECT_ID,
    order: { panelCurrentIterationId: currentIterationId },
    ...(limit !== undefined ? { limit } : {}),
    detailLevel: "summary",
  });
  return result._unsafeUnwrap();
}

const ids = async (currentIterationId: string | null, limit?: number) =>
  (await panelOrder(currentIterationId, limit)).map((story) => story.id);

describe("D1StoryRepository.list panel order", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await createDb(env.DB)
      .insert(projectsTable)
      .values({ id: PROJECT_ID, name: "Project" });
    await createDb(env.DB)
      .insert(iterationsTable)
      .values([
        {
          id: PAST_ITERATION_ID,
          projectId: PROJECT_ID,
          iterationNumber: 1,
          startDate: "2026-11-01",
          endDate: "2026-11-08",
        },
        {
          id: CURRENT_ITERATION_ID,
          projectId: PROJECT_ID,
          iterationNumber: 2,
          startDate: "2026-11-08",
          endDate: "2026-11-15",
        },
      ]);
  });

  it("orders sections as the UI panels and applies the limit afterwards", async () => {
    await insertStories([
      { id: "icebox", position: 1, isIcebox: true },
      { id: "backlog-5", position: 5 },
      {
        id: "done-old",
        position: 9,
        status: "Accepted",
        statusChangedAt: "2026-11-01 00:00:00",
        iterationId: PAST_ITERATION_ID,
      },
      { id: "current-started", position: 3, status: "Started" },
      {
        id: "current-accepted",
        position: 20,
        status: "Accepted",
        statusChangedAt: "2026-11-09 00:00:00",
        iterationId: CURRENT_ITERATION_ID,
      },
      { id: "backlog-2", position: 2 },
      {
        id: "done-new",
        position: 10,
        status: "Accepted",
        statusChangedAt: "2026-11-05 00:00:00",
      },
    ]);
    const expected = [
      "done-new",
      "done-old",
      "current-accepted",
      "current-started",
      "backlog-2",
      "backlog-5",
      "icebox",
    ];

    expect(await ids(CURRENT_ITERATION_ID)).toEqual(expected);
    expect(await ids(CURRENT_ITERATION_ID, 4)).toEqual(expected.slice(0, 4));
  });

  it("breaks ties like the UI", async () => {
    const same = "2026-11-09 00:00:00";
    const accepted = {
      status: "Accepted",
      statusChangedAt: same,
      position: 1,
    };
    await insertStories([
      { ...accepted, id: "done-a" },
      { ...accepted, id: "done-b" },
      { ...accepted, id: "current-b", iterationId: CURRENT_ITERATION_ID },
      { ...accepted, id: "current-a", iterationId: CURRENT_ITERATION_ID },
      { id: "backlog-b", position: 4 },
      { id: "backlog-a", position: 4 },
    ]);

    expect(await ids(CURRENT_ITERATION_ID)).toEqual([
      "done-b",
      "done-a",
      "current-a",
      "current-b",
      "backlog-a",
      "backlog-b",
    ]);
  });

  it.each([
    CURRENT_ITERATION_ID,
    null,
  ])("groups every combination into the same section as resolveStorySection (current iteration: %s)", async (currentIterationId) => {
    let position = 0;
    await insertStories(
      STORY_STATUSES.flatMap((status) =>
        [null, PAST_ITERATION_ID, CURRENT_ITERATION_ID].flatMap((iterationId) =>
          [false, true].map((isIcebox) => {
            position += 1;
            return {
              id: `story-${String(position).padStart(3, "0")}`,
              position,
              status,
              iterationId,
              isIcebox,
            };
          }),
        ),
      ),
    );

    const sections = (await panelOrder(currentIterationId)).map((story) =>
      resolveStorySection(story, currentIterationId),
    );

    const rank = ["Done", "Current", "Backlog", "Icebox"];
    expect(sections).toHaveLength(position);
    expect(sections).toEqual(
      [...sections].sort((a, b) => rank.indexOf(a) - rank.indexOf(b)),
    );
  });
});
