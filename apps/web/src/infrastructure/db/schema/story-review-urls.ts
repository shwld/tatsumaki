import { sql } from "drizzle-orm";
import { sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { storiesTable } from "./stories";

export const storyReviewUrlsTable = sqliteTable(
  "story_review_urls",
  {
    id: text("id").primaryKey(),
    storyId: text("story_id")
      .notNull()
      .references(() => storiesTable.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    url: text("url").notNull(),
    createdBy: text("created_by"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("story_review_urls_story_url").on(table.storyId, table.url),
  ],
);
