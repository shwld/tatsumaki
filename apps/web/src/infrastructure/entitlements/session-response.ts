import type { AcquisitionResult } from "../../application/ports/acquisition-choices";
import { z } from "zod";
import { httpsUrlSchema } from "./https-url";

const sessionSchema = z.object({ url: httpsUrlSchema });

const acquisitionSchema = z.union([
  sessionSchema,
  z.object({
    status: z.literal("refused"),
    notice: z.object({ text: z.string().min(1), url: httpsUrlSchema }),
  }),
]);

export const parseAcquisitionResponse = (
  response: unknown,
): AcquisitionResult => acquisitionSchema.parse(response);

export const parseSessionResponse = (response: unknown): { url: string } =>
  sessionSchema.parse(response);
