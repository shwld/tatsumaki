import { z } from "zod";
import type {
  ProjectCreationEligibilityGateway,
  ProjectCreationInvitationGateway,
} from "../../application/ports/project-creation-eligibility";
import type { ControlPlaneRpc } from "./control-plane-entitlement-provider";

const responseSchema = z.discriminatedUnion("status", [
  z.object({ projectId: z.string().min(1), status: z.literal("allowed") }),
  z.object({
    projectId: z.string().min(1),
    status: z.literal("pending"),
    deadline: z.iso.datetime(),
  }),
  z.object({ projectId: z.string().min(1), status: z.literal("denied") }),
]);

const parseEligibility = (value: unknown, projectId: string) => {
  const response = responseSchema.parse(value);
  if (response.projectId !== projectId)
    throw new Error("Control Plane returned a different project");
  return response;
};

export class ControlPlaneCreationEligibility
  implements ProjectCreationEligibilityGateway, ProjectCreationInvitationGateway
{
  constructor(
    private readonly controlPlane: Pick<
      ControlPlaneRpc,
      | "getCreationEligibility"
      | "recordProjectCreationOutcome"
      | "startInvitationAcquisition"
    >,
  ) {}

  async getEligibility(
    input: Parameters<ProjectCreationEligibilityGateway["getEligibility"]>[0],
  ) {
    return parseEligibility(
      await this.controlPlane.getCreationEligibility(input),
      input.projectId,
    );
  }
  async startInvitation(
    input: Parameters<ProjectCreationInvitationGateway["startInvitation"]>[0],
  ) {
    return parseEligibility(
      await this.controlPlane.startInvitationAcquisition(input),
      input.projectId,
    );
  }
  async recordOutcome(
    input: import("../../domain/repositories/project-creation-request-repository").ProjectCreationOutcome,
  ): Promise<void> {
    await this.controlPlane.recordProjectCreationOutcome(input);
  }
}
