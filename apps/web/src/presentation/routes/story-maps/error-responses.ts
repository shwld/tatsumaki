import {
  INVALID_STORY_MAP_INPUT_ERROR,
  type ManageStoryMapError,
  STORY_MAP_ELEMENT_NOT_FOUND_ERROR,
  STORY_MAP_FORBIDDEN_ERROR,
  STORY_MAP_NOT_FOUND_ERROR,
} from "../../../application/usecases/manage-story-maps";

export function toStoryMapErrorResponse(error: ManageStoryMapError) {
  switch (error) {
    case STORY_MAP_FORBIDDEN_ERROR:
      return {
        status: 403,
        body: { error: "You cannot change this story map", code: "FORBIDDEN" },
      } as const;
    case STORY_MAP_NOT_FOUND_ERROR:
    case STORY_MAP_ELEMENT_NOT_FOUND_ERROR:
      return {
        status: 404,
        body: { error: "Story map not found", code: "STORY_MAP_NOT_FOUND" },
      } as const;
    case INVALID_STORY_MAP_INPUT_ERROR:
      return {
        status: 400,
        body: { error: "Invalid story map input", code: "INVALID_INPUT" },
      } as const;
    default:
      return {
        status: 500,
        body: { error: "Failed to process story map" },
      } as const;
  }
}
