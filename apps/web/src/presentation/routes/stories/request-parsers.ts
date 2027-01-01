type ParseOk<T> = { ok: true; value: T };
type ParseErr = { ok: false; message: string };

type ParseResult<T> = ParseOk<T> | ParseErr;

export const RELEASE_DATE_INVALID_MESSAGE =
  "releaseDate must be an existing calendar date (YYYY-MM-DD) or null";

/** Absent and null are valid; a string must be a calendar date that exists, not just YYYY-MM-DD shaped. */
export function isValidReleaseDateField(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  if (value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}

export type CreateStoryRequest = {
  title: string;
  description: string;
  type: string;
  status: string;
  storyPoint: number | null;
  labelIds: string[];
  panel: "icebox" | "backlog" | "current";
  isIcebox: boolean;
  ownerIds: string[];
  requesterId: string | null;
  releaseDate?: string | null;
};

export type UpdateStoryRequest = {
  title?: string;
  description?: string;
  type?: string;
  status?: string;
  storyPoint?: number | null;
  labelIds?: string[];
  addLabelIds?: string[];
  removeLabelIds?: string[];
  isIcebox?: boolean;
  ownerIds?: string[];
  requesterId?: string | null;
  releaseDate?: string | null;
  expected?: { status: string; statusRevision: number };
};

type MoveStoryNextToRequest = {
  storyId: string;
  position: "before" | "after";
  anchorStoryId: string;
};

export type ReorderStoriesRequest = {
  orderedIds: string[];
};

export type StoryBlockerRequest = {
  relation: "blockedBy" | "blocks";
  targetStoryId: string;
};

export type BulkUpdateStoryStatusRequest = {
  storyIds: string[];
  status: string;
};

export type BulkAddStoryLabelsRequest = {
  storyIds: string[];
  labelIds: string[];
};

/** A story belongs to an epic by carrying the epic's label (ADR-0013); there is no direct epic reference to write. */
export const EPIC_ID_WRITE_REMOVED_MESSAGE =
  "epicId is no longer accepted. A story belongs to an epic by carrying the epic's label: send that label ID in labelIds or addLabelIds";

/** Labels are referenced by ID only (ADR-0013); a name list is rejected instead of silently ignored. */
export const LABEL_NAMES_WRITE_REMOVED_MESSAGE =
  "labels (names) is no longer accepted. Reference labels by ID with labelIds, addLabelIds or removeLabelIds (see GET /labels)";

const LABEL_ID_FIELDS = ["labelIds", "addLabelIds", "removeLabelIds"] as const;

function invalidLabelIdField(body: Record<string, unknown>): string | null {
  for (const field of LABEL_ID_FIELDS) {
    const value = body[field];
    if (
      value !== undefined &&
      (!Array.isArray(value) || value.some((id) => typeof id !== "string"))
    ) {
      return `${field} must be an array of strings`;
    }
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => {
      return typeof entry === "string" && entry.length > 0;
    })
  );
}

const isReviewUrlList = (
  value: unknown,
): value is { type: string; url: string }[] =>
  Array.isArray(value) &&
  value.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.type === "string" &&
      typeof entry.url === "string",
  );

/**
 * The review URL fields of the agent-facing API. The web app's `/api` only
 * reads review URLs, so its request parsers leave these out.
 */
export function parseReviewUrlFields(
  body: Record<string, unknown>,
): ParseResult<{
  reviewUrls?: { type: string; url: string }[];
  addReviewUrls?: { type: string; url: string }[];
  removeReviewUrls?: string[];
}> {
  const { reviewUrls, addReviewUrls, removeReviewUrls } = body;
  for (const [name, value] of Object.entries({ reviewUrls, addReviewUrls })) {
    if (value !== undefined && !isReviewUrlList(value)) {
      return {
        ok: false,
        message: `${name} must be an array of objects with a type and a url`,
      };
    }
  }
  if (
    removeReviewUrls !== undefined &&
    (!Array.isArray(removeReviewUrls) ||
      removeReviewUrls.some((url) => typeof url !== "string"))
  ) {
    return { ok: false, message: "removeReviewUrls must be an array of URLs" };
  }
  return {
    ok: true,
    value: {
      ...(isReviewUrlList(reviewUrls) ? { reviewUrls } : {}),
      ...(isReviewUrlList(addReviewUrls) ? { addReviewUrls } : {}),
      ...(Array.isArray(removeReviewUrls)
        ? { removeReviewUrls: removeReviewUrls as string[] }
        : {}),
    },
  };
}

export function parseCreateStoryRequest(
  body: unknown,
): ParseResult<CreateStoryRequest> {
  if (!isRecord(body)) {
    return { ok: false, message: "Invalid JSON body" };
  }

  if (typeof body.title !== "string") {
    return { ok: false, message: "Story title is required" };
  }

  if (body.description !== undefined && typeof body.description !== "string") {
    return { ok: false, message: "Story description must be a string" };
  }

  if (body.type !== undefined && typeof body.type !== "string") {
    return { ok: false, message: "Story type must be a string" };
  }

  if (body.status !== undefined && typeof body.status !== "string") {
    return { ok: false, message: "Story status must be a string" };
  }

  if (
    body.storyPoint !== undefined &&
    body.storyPoint !== null &&
    typeof body.storyPoint !== "number"
  ) {
    return { ok: false, message: "Story point must be a number or null" };
  }

  if (body.labels !== undefined || body.addLabelNames !== undefined) {
    return { ok: false, message: LABEL_NAMES_WRITE_REMOVED_MESSAGE };
  }

  const invalidLabelIds = invalidLabelIdField(body);
  if (invalidLabelIds) {
    return { ok: false, message: invalidLabelIds };
  }

  if (
    body.panel !== undefined &&
    body.panel !== "icebox" &&
    body.panel !== "backlog" &&
    body.panel !== "current"
  ) {
    return {
      ok: false,
      message: "panel must be one of icebox, backlog, or current",
    };
  }

  if (body.epicId !== undefined) {
    return { ok: false, message: EPIC_ID_WRITE_REMOVED_MESSAGE };
  }

  if (body.isIcebox !== undefined && typeof body.isIcebox !== "boolean") {
    return { ok: false, message: "isIcebox must be a boolean" };
  }

  if (
    body.ownerIds !== undefined &&
    (!Array.isArray(body.ownerIds) ||
      body.ownerIds.some((ownerId) => {
        return typeof ownerId !== "string";
      }))
  ) {
    return { ok: false, message: "Story owners must be an array of user IDs" };
  }

  if (
    body.requesterId !== undefined &&
    body.requesterId !== null &&
    typeof body.requesterId !== "string"
  ) {
    return { ok: false, message: "Requester must be a user ID or null" };
  }

  if (!isValidReleaseDateField(body.releaseDate)) {
    return { ok: false, message: RELEASE_DATE_INVALID_MESSAGE };
  }

  return {
    ok: true,
    value: {
      panel:
        body.panel === "icebox" ||
        body.panel === "backlog" ||
        body.panel === "current"
          ? body.panel
          : body.isIcebox === true
            ? "icebox"
            : "backlog",
      title: body.title,
      description: typeof body.description === "string" ? body.description : "",
      type: typeof body.type === "string" ? body.type : "feature",
      status: typeof body.status === "string" ? body.status : "Unstarted",
      storyPoint:
        typeof body.storyPoint === "number" || body.storyPoint === null
          ? body.storyPoint
          : null,
      labelIds: Array.isArray(body.labelIds) ? (body.labelIds as string[]) : [],
      isIcebox:
        body.panel === "icebox"
          ? true
          : body.panel === "backlog" || body.panel === "current"
            ? false
            : body.isIcebox === true,
      ownerIds: Array.isArray(body.ownerIds) ? (body.ownerIds as string[]) : [],
      requesterId:
        typeof body.requesterId === "string" || body.requesterId === null
          ? body.requesterId
          : null,
      releaseDate:
        typeof body.releaseDate === "string" || body.releaseDate === null
          ? (body.releaseDate as string | null)
          : undefined,
    },
  };
}

export function parseUpdateStoryRequest(
  body: unknown,
): ParseResult<UpdateStoryRequest> {
  if (!isRecord(body)) {
    return { ok: false, message: "Invalid JSON body" };
  }

  if (body.title !== undefined && typeof body.title !== "string") {
    return { ok: false, message: "Story title must be a string" };
  }

  if (body.description !== undefined && typeof body.description !== "string") {
    return { ok: false, message: "Story description must be a string" };
  }

  if (body.type !== undefined && typeof body.type !== "string") {
    return { ok: false, message: "Story type must be a string" };
  }

  if (body.status !== undefined && typeof body.status !== "string") {
    return { ok: false, message: "Story status must be a string" };
  }

  if (
    body.storyPoint !== undefined &&
    body.storyPoint !== null &&
    typeof body.storyPoint !== "number"
  ) {
    return { ok: false, message: "Story point must be a number or null" };
  }

  if (body.labels !== undefined || body.addLabelNames !== undefined) {
    return { ok: false, message: LABEL_NAMES_WRITE_REMOVED_MESSAGE };
  }

  const invalidLabelIds = invalidLabelIdField(body);
  if (invalidLabelIds) {
    return { ok: false, message: invalidLabelIds };
  }

  if (body.epicId !== undefined) {
    return { ok: false, message: EPIC_ID_WRITE_REMOVED_MESSAGE };
  }

  if (body.isIcebox !== undefined && typeof body.isIcebox !== "boolean") {
    return { ok: false, message: "isIcebox must be a boolean" };
  }

  if (
    body.ownerIds !== undefined &&
    (!Array.isArray(body.ownerIds) ||
      body.ownerIds.some((ownerId) => {
        return typeof ownerId !== "string";
      }))
  ) {
    return { ok: false, message: "Story owners must be an array of user IDs" };
  }

  if (
    body.requesterId !== undefined &&
    body.requesterId !== null &&
    typeof body.requesterId !== "string"
  ) {
    return { ok: false, message: "Requester must be a user ID or null" };
  }

  if (!isValidReleaseDateField(body.releaseDate)) {
    return { ok: false, message: RELEASE_DATE_INVALID_MESSAGE };
  }

  const { expected } = body;
  if (
    expected !== undefined &&
    (!isRecord(expected) ||
      typeof expected.status !== "string" ||
      !Number.isInteger(expected.statusRevision))
  ) {
    return {
      ok: false,
      message: "expected must have a status and statusRevision",
    };
  }

  return {
    ok: true,
    value: {
      ...(expected !== undefined
        ? {
            expected: expected as { status: string; statusRevision: number },
          }
        : {}),
      ...(body.title !== undefined ? { title: body.title as string } : {}),
      ...(body.description !== undefined
        ? { description: body.description as string }
        : {}),
      ...(body.type !== undefined ? { type: body.type as string } : {}),
      ...(body.status !== undefined ? { status: body.status as string } : {}),
      ...(body.storyPoint !== undefined
        ? { storyPoint: body.storyPoint as number | null }
        : {}),
      ...(body.labelIds !== undefined
        ? { labelIds: body.labelIds as string[] }
        : {}),
      ...(body.addLabelIds !== undefined
        ? { addLabelIds: body.addLabelIds as string[] }
        : {}),
      ...(body.removeLabelIds !== undefined
        ? { removeLabelIds: body.removeLabelIds as string[] }
        : {}),
      ...(body.isIcebox !== undefined
        ? { isIcebox: body.isIcebox as boolean }
        : {}),
      ...(body.ownerIds !== undefined
        ? { ownerIds: body.ownerIds as string[] }
        : {}),
      ...(body.requesterId !== undefined
        ? { requesterId: body.requesterId as string | null }
        : {}),
      ...(body.releaseDate !== undefined
        ? { releaseDate: body.releaseDate as string | null }
        : {}),
    },
  };
}

export function parseMoveStoryNextToRequest(
  body: unknown,
): ParseResult<MoveStoryNextToRequest> {
  if (!isRecord(body) || !isRecord(body.placement)) {
    return { ok: false, message: "storyId and placement must be valid" };
  }
  const { storyId, placement } = body;
  const { position, anchorStoryId } = placement;
  if (
    typeof storyId !== "string" ||
    storyId.length === 0 ||
    (position !== "before" && position !== "after") ||
    typeof anchorStoryId !== "string" ||
    anchorStoryId.length === 0
  ) {
    return { ok: false, message: "storyId and placement must be valid" };
  }
  return { ok: true, value: { storyId, position, anchorStoryId } };
}

export function parseReorderStoriesRequest(
  body: unknown,
): ParseResult<ReorderStoriesRequest> {
  if (!isRecord(body)) {
    return { ok: false, message: "Invalid JSON body" };
  }

  if (
    !Array.isArray(body.orderedIds) ||
    body.orderedIds.some((storyId) => {
      return typeof storyId !== "string";
    })
  ) {
    return { ok: false, message: "orderedIds must be an array of story IDs" };
  }

  return {
    ok: true,
    value: { orderedIds: body.orderedIds as string[] },
  };
}

export function parseStoryBlockerRequest(
  body: unknown,
): ParseResult<StoryBlockerRequest> {
  if (!isRecord(body)) {
    return { ok: false, message: "Invalid JSON body" };
  }

  if (body.relation !== "blockedBy" && body.relation !== "blocks") {
    return {
      ok: false,
      message: "relation must be blockedBy or blocks",
    };
  }

  if (
    typeof body.targetStoryId !== "string" ||
    body.targetStoryId.length === 0
  ) {
    return {
      ok: false,
      message: "targetStoryId is required",
    };
  }

  return {
    ok: true,
    value: {
      relation: body.relation,
      targetStoryId: body.targetStoryId,
    },
  };
}

export function parseBulkUpdateStoryStatusRequest(
  body: unknown,
): ParseResult<BulkUpdateStoryStatusRequest> {
  if (!isRecord(body)) {
    return { ok: false, message: "Invalid JSON body" };
  }

  if (!isNonEmptyStringArray(body.storyIds)) {
    return { ok: false, message: "storyIds must be a non-empty string array" };
  }

  if (typeof body.status !== "string") {
    return { ok: false, message: "status must be a string" };
  }

  return {
    ok: true,
    value: {
      storyIds: body.storyIds,
      status: body.status,
    },
  };
}

export function parseBulkAddStoryLabelsRequest(
  body: unknown,
): ParseResult<BulkAddStoryLabelsRequest> {
  if (!isRecord(body)) {
    return { ok: false, message: "Invalid JSON body" };
  }

  if (!isNonEmptyStringArray(body.storyIds)) {
    return { ok: false, message: "storyIds must be a non-empty string array" };
  }

  if (body.labels !== undefined) {
    return { ok: false, message: LABEL_NAMES_WRITE_REMOVED_MESSAGE };
  }

  if (!isNonEmptyStringArray(body.labelIds)) {
    return { ok: false, message: "labelIds must be a non-empty string array" };
  }

  return {
    ok: true,
    value: {
      storyIds: body.storyIds,
      labelIds: body.labelIds,
    },
  };
}
