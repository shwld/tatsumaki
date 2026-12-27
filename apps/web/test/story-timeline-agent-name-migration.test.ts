import { WEB_ACTOR_ORIGIN } from "../src/domain/entities/story-timeline";
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1StoryActivityRepository } from "../src/infrastructure/db/repositories/d1-story-activity-repository";
import { resetDatabase } from "./helpers/db";

describe("0086_add_story_timeline_agent_name", () => {
  it("leaves existing history without an agent", async () => {
    await resetDatabase(env.DB);
    const migration = env.TEST_MIGRATIONS.find(
      (item) => item.name === "0086_add_story_timeline_agent_name.sql",
    );
    if (!migration) throw new Error("migration 0086 not found");
    await env.DB.prepare(
      "ALTER TABLE story_timeline_entries DROP COLUMN agent_name",
    ).run();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO projects (id, name) VALUES ('p', 'P')"),
      env.DB.prepare(
        "INSERT INTO story_timeline_entries (id, project_id, entry_type, actor_name, action, field_name) VALUES ('old', 'p', 'activity', 'a', 'created', 'story')",
      ),
    ]);

    for (const query of migration.queries) {
      await env.DB.prepare(query).run();
    }

    const page = await new D1StoryActivityRepository(
      env.DB,
      WEB_ACTOR_ORIGIN,
    ).listByProject("p");
    expect(page._unsafeUnwrap().entries).toMatchObject([
      { id: "old", agentName: null },
    ]);
  });
});
