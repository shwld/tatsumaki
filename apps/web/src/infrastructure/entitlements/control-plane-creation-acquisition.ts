import { z } from "zod";
import {
  OFFER_ID_PATTERN,
  type ProjectCreationAcquisition,
  type ProjectCreationAcquisitionInput,
  type ProjectCreationOfferGateway,
  type ShownOffer,
} from "../../application/ports/project-creation-acquisition";
import type { ControlPlaneRpc } from "./control-plane-entitlement-provider";
import { httpsUrlSchema } from "./https-url";
import { parseSessionResponse } from "./session-response";

const noticeSchema = z.object({
  text: z.string().min(1),
  url: httpsUrlSchema,
});

const offerSchema = z.object({
  offer: noticeSchema
    .extend({ id: z.string().regex(OFFER_ID_PATTERN) })
    .nullable(),
});

const offeredSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("redirect"), url: httpsUrlSchema }),
  z.object({ status: z.literal("unavailable"), notice: noticeSchema }),
]);

export class ControlPlaneCreationAcquisition
  implements ProjectCreationAcquisition, ProjectCreationOfferGateway
{
  constructor(
    private readonly rpc: Pick<
      ControlPlaneRpc,
      | "getCreationOffer"
      | "startCreationAcquisition"
      | "startOfferedAcquisition"
    >,
  ) {}

  async getOffer(input: { accountId: string; locale: "ja" | "en" }) {
    return offerSchema.parse(await this.rpc.getCreationOffer(input));
  }

  async start(input: ProjectCreationAcquisitionInput) {
    return parseSessionResponse(await this.rpc.startCreationAcquisition(input));
  }

  async startOffered(input: ProjectCreationAcquisitionInput & ShownOffer) {
    return offeredSchema.parse(await this.rpc.startOfferedAcquisition(input));
  }
}
