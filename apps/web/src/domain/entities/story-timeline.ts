export const STORY_ACTIVITY_ACTIONS = [
  "field_changed",
  "created",
  "deleted",
  "archived",
  "unarchived",
  "decision_requested",
  "decision_answered",
  "decision_acknowledged",
  "decision_cancelled",
] as const;
export const STORY_ACTIVITY_FIELDS = [
  "title",
  "description",
  "type",
  "status",
  "storyPoint",
  "labels",
  "labelIds",
  "reviewUrls",
  "story",
  "decision",
] as const;

export const ACTOR_CHANNELS = ["web", "cli", "mcp"] as const;
export type ActorChannel = (typeof ACTOR_CHANNELS)[number];

/**
 * How an operation reached the server, recorded on timeline entries. Display
 * metadata only; `agentName` is self-reported by the client.
 */
export type ActorOrigin = {
  channel: ActorChannel | null;
  agentName: string | null;
  apiKeyName: string | null;
};

export const WEB_ACTOR_ORIGIN: ActorOrigin = {
  channel: "web",
  agentName: null,
  apiKeyName: null,
};

export type StoryActivityAction = (typeof STORY_ACTIVITY_ACTIONS)[number];
export type StoryActivityField = (typeof STORY_ACTIVITY_FIELDS)[number];

export type StoryActivity = {
  __typename: "StoryActivity";
  id: string;
  storyId: string;
  actorUserId: string | null;
  actorName: string;
  action: StoryActivityAction;
  fieldName: StoryActivityField;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
};

export type StoryComment = {
  __typename: "StoryComment";
  id: string;
  storyId: string;
  userId: string;
  actorName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type StoryTimelineActivityEntry = {
  __typename: "StoryTimelineActivityEntry";
  entryType: "activity";
  id: string;
  storyId: string;
  actorUserId: string | null;
  actorName: string;
  agentName: string | null;
  actorChannel: ActorChannel | null;
  apiKeyName: string | null;
  action: StoryActivityAction;
  fieldName: StoryActivityField;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
};

export type StoryTimelineCommentEntry = {
  __typename: "StoryTimelineCommentEntry";
  entryType: "comment";
  id: string;
  storyId: string;
  actorUserId: string | null;
  actorName: string;
  agentName: string | null;
  actorChannel: ActorChannel | null;
  apiKeyName: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type StoryTimelineEntry =
  | StoryTimelineActivityEntry
  | StoryTimelineCommentEntry;

export type ProjectHistoryEntry = {
  __typename: "ProjectHistoryEntry";
  id: string;
  storyId: string | null;
  storyTitle: string | null;
  actorUserId: string | null;
  actorName: string;
  agentName: string | null;
  actorChannel: ActorChannel | null;
  apiKeyName: string | null;
  action: StoryActivityAction;
  fieldName: StoryActivityField;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
};
