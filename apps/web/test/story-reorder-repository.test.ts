import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  STORY_ARCHIVED_ERROR,
  STORY_REPOSITORY_ERROR,
} from "../src/domain/repositories/story-repository";
import { createDb } from "../src/infrastructure/db/client";
import { D1StoryRepository } from "../src/infrastructure/db/repositories/d1-story-repository";
import { projectsTable } from "../src/infrastructure/db/schema/projects";
import { storiesTable } from "../src/infrastructure/db/schema/stories";
import { resetDatabase } from "./helpers/db";

const projectId = "reorder-test-project";

async function insertStories(positions: Record<string, number>) {
  const db = createDb(env.DB);
  for (const [index, [id, position]] of Object.entries(positions).entries()) {
    await db.insert(storiesTable).values({
      id,
      projectId,
      storyNumber: index + 1,
      title: id,
      description: "",
      position,
    });
  }
}

async function reorder(orderedIds: string[]) {
  return new D1StoryRepository(env.DB).reorder({ projectId, orderedIds });
}

async function positions() {
  const { results } = await env.DB.prepare(
    "select id, position from stories where project_id = ? and archived_at is null order by position, id",
  )
    .bind(projectId)
    .all<{ id: string; position: number }>();
  return results.map((row) => [row.id, row.position]);
}

async function history() {
  const result = await new D1StoryRepository(env.DB).listPriorityHistory(
    projectId,
  );
  return result
    ._unsafeUnwrap()
    .map((row) => [row.storyId, row.fromPosition, row.toPosition])
    .sort();
}

/** Runs `change` between the reorder's read and its write. */
function beforeNextWrites(times: number, change: () => Promise<unknown>) {
  const batch = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, "batch");
  for (let index = 0; index < times; index += 1) {
    spy.mockImplementationOnce(async (statements) => {
      await change();
      return batch(statements);
    });
  }
  return spy;
}

describe("story reorder", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetDatabase(env.DB);
    await createDb(env.DB)
      .insert(projectsTable)
      .values({ id: projectId, name: "Project" });
  });

  it("swaps tied stories and records only the stories that moved", async () => {
    await insertStories({ a: 1, b: 1, c: 2, d: 5 });

    await reorder(["b", "a"]);

    expect(await positions()).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
      ["d", 5],
    ]);
    expect(await history()).toEqual([["a", 1, 2]]);
  });

  it("keeps the relative order of the stories left out", async () => {
    await insertStories({ a: 1, b: 1, c: 1, d: 1, e: 2 });

    await reorder(["d", "b"]);

    expect((await positions()).map(([id]) => id)).toEqual([
      "a",
      "d",
      "c",
      "b",
      "e",
    ]);
  });

  it("only exchanges positions when they are all distinct", async () => {
    await insertStories({ a: 1, b: 4, c: 9 });

    await reorder(["c", "a"]);

    expect(await positions()).toEqual([
      ["c", 1],
      ["b", 4],
      ["a", 9],
    ]);
    expect(await history()).toEqual([
      ["a", 1, 9],
      ["c", 9, 1],
    ]);
  });

  it("recalculates when a position changes before the write", async () => {
    await insertStories({ a: 1, b: 2, c: 3 });
    beforeNextWrites(1, () =>
      createDb(env.DB)
        .update(storiesTable)
        .set({ position: 7 })
        .where(eq(storiesTable.id, "b")),
    );

    expect((await reorder(["b", "a"])).isOk()).toBe(true);

    expect(await positions()).toEqual([
      ["b", 1],
      ["c", 3],
      ["a", 7],
    ]);
    expect(await history()).toEqual([
      ["a", 1, 7],
      ["b", 7, 1],
    ]);
  });

  it("writes nothing when positions keep changing", async () => {
    await insertStories({ a: 1, b: 2 });
    let position = 10;
    beforeNextWrites(3, () =>
      createDb(env.DB)
        .update(storiesTable)
        .set({ position: position++ })
        .where(eq(storiesTable.id, "b")),
    );

    expect((await reorder(["b", "a"]))._unsafeUnwrapErr()).toBe(
      STORY_REPOSITORY_ERROR,
    );

    expect(await positions()).toEqual([
      ["a", 1],
      ["b", 12],
    ]);
    expect(await history()).toEqual([]);
  });

  it("writes nothing when a reordered story is archived before the write", async () => {
    await insertStories({ a: 1, b: 1 });
    beforeNextWrites(1, () =>
      createDb(env.DB)
        .update(storiesTable)
        .set({ archivedAt: "2026-12-08T00:00:00.000Z" })
        .where(eq(storiesTable.id, "a")),
    );

    expect((await reorder(["b", "a"]))._unsafeUnwrapErr()).toBe(
      STORY_ARCHIVED_ERROR,
    );

    expect(await positions()).toEqual([["b", 1]]);
    expect(await history()).toEqual([]);
  });
});
