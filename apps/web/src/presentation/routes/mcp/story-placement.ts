import { z } from "zod";

export const mcpStoryPlacementSchema = z
  .object({
    position: z.enum(["top", "end", "after", "before"]),
    relativeToStoryNumber: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Required for after and before, not allowed otherwise."),
  })
  .strict()
  .describe("Position among the stories outside the Icebox.");
