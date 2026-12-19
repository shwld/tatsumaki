import { z } from "zod";
import type { AcquisitionChoicesGateway } from "../../application/ports/acquisition-choices";
import { OFFER_ID_PATTERN } from "../../application/ports/project-creation-acquisition";
import type { ControlPlaneRpc } from "./control-plane-entitlement-provider";

const choiceId = z.string().regex(OFFER_ID_PATTERN);

const choicesSchema = z.object({
  choices: z
    .object({
      label: z.string().min(1),
      options: z
        .array(z.object({ id: choiceId, label: z.string().min(1) }))
        .min(1),
      defaultId: choiceId,
    })
    .nullable(),
});

export class ControlPlaneAcquisitionChoices
  implements AcquisitionChoicesGateway
{
  constructor(
    private readonly rpc: Pick<ControlPlaneRpc, "getAcquisitionChoices">,
  ) {}

  async getChoices(
    input: Parameters<AcquisitionChoicesGateway["getChoices"]>[0],
  ) {
    return choicesSchema.parse(await this.rpc.getAcquisitionChoices(input));
  }
}
