import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { projectsTable } from "./projects";
import { storiesTable } from "./stories";

export const storyDecisionsTable = sqliteTable("story_decisions", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  storyId: text("story_id")
    .notNull()
    .references(() => storiesTable.id, { onDelete: "cascade" }),
  number: integer("number").notNull(),
  status: text("status").notNull().default("open"),
  question: text("question").notNull(),
  context: text("context").notNull().default(""),
  formJson: text("form_json").notNull(),
  answerJson: text("answer_json"),
  answerRevision: integer("answer_revision").notNull().default(0),
  answeredByUserId: text("answered_by_user_id"),
  answeredAt: text("answered_at"),
  requestedByUserId: text("requested_by_user_id"),
  agentName: text("agent_name"),
  actorChannel: text("actor_channel"),
  acknowledgedAt: text("acknowledged_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** The last decision number of each project; numbers are never reused. */
export const storyDecisionCountersTable = sqliteTable(
  "story_decision_counters",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projectsTable.id, { onDelete: "cascade" }),
    lastNumber: integer("last_number").notNull(),
  },
);
