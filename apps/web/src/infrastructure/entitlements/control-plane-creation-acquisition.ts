import { z } from "zod";
import type {
  ProjectCreationAcquisition,
  ProjectCreationAcquisitionInput,
  ProjectCreationOfferGateway,
} from "../../application/ports/project-creation-acquisition";
import type { ControlPlaneRpc } from "./control-plane-entitlement-provider";
import { httpsUrlSchema } from "./https-url";
import { parseSessionResponse } from "./session-response";

const offerSchema = z.object({
  trialDays: z.number().int().positive().nullable(),
});

const trialSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("redirect"), url: httpsUrlSchema }),
  z.object({ status: z.literal("unavailable") }),
]);

export class ControlPlaneCreationAcquisition
  implements ProjectCreationAcquisition, ProjectCreationOfferGateway
{
  constructor(
    private readonly rpc: Pick<
      ControlPlaneRpc,
      "getCreationOffer" | "startCreationAcquisition" | "startTrialAcquisition"
    >,
  ) {}

  async getOffer(input: { accountId: string }) {
    return offerSchema.parse(await this.rpc.getCreationOffer(input));
  }

  async start(input: ProjectCreationAcquisitionInput) {
    return parseSessionResponse(await this.rpc.startCreationAcquisition(input));
  }

  async startTrial(input: ProjectCreationAcquisitionInput) {
    const response = trialSchema.parse(
      await this.rpc.startTrialAcquisition(input),
    );
    return response.status === "redirect" ? { url: response.url } : null;
  }
}
