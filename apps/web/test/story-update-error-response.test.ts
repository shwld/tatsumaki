import { describe, expect, it } from "vitest";

import {
  ITERATION_DATE_OVERLAP_ERROR,
  ITERATION_REPOSITORY_ERROR,
} from "../src/domain/repositories/iteration-repository";
import { toUpdateStoryErrorResponse } from "../src/presentation/routes/stories/error-responses";

describe("toUpdateStoryErrorResponse", () => {
  it("says to check the iteration settings when the new iteration overlaps", () => {
    expect(toUpdateStoryErrorResponse(ITERATION_DATE_OVERLAP_ERROR)).toEqual({
      message: expect.stringContaining("iteration settings"),
      status: 409,
    });
  });

  it("names the current iteration when storing it fails", () => {
    expect(toUpdateStoryErrorResponse(ITERATION_REPOSITORY_ERROR)).toEqual({
      message: "Failed to create the current iteration",
      status: 500,
    });
  });
});
