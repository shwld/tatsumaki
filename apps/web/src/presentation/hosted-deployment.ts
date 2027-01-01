import type { Bindings } from "../index";

/**
 * Whether this is the official hosted deployment, where a missing setting must
 * fail closed. Billing can be turned off there (ENTITLEMENT_MODE=unlimited), so
 * HOSTED_DEPLOYMENT marks it. A control-plane deployment without the marker
 * still counts.
 */
export const isHostedDeployment = (
  env: Pick<Bindings, "HOSTED_DEPLOYMENT" | "ENTITLEMENT_MODE">,
): boolean =>
  env.HOSTED_DEPLOYMENT === "true" || env.ENTITLEMENT_MODE === "control-plane";
