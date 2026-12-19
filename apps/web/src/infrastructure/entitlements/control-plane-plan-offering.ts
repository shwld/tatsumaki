import { z } from "zod";
import type { PlanOffering } from "../../application/ports/plan-offering";
import type { ControlPlaneRpc } from "./control-plane-entitlement-provider";
import { httpsUrlSchema } from "./https-url";

const text = z.string().min(1);

const offeringSchema = z.object({
  offering: z
    .object({
      heading: text,
      plans: z.array(z.object({ label: text, price: text })).min(1),
      notes: z.array(text),
      link: z.object({ text, url: httpsUrlSchema }),
    })
    .nullable(),
});

export const getPlanOffering = async (
  rpc: Pick<ControlPlaneRpc, "getPlanOffering">,
  locale: "ja" | "en",
): Promise<PlanOffering | null> =>
  offeringSchema.parse(await rpc.getPlanOffering({ locale })).offering;
