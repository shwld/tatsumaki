import type { Bindings } from "../index";
import { getPlanOffering } from "../infrastructure/entitlements/control-plane-plan-offering";
import { renderLandingPage, resolveLandingLanguage } from "./landing-page";

export async function serveLandingPage(
  request: Request,
  env: Bindings,
): Promise<Response> {
  if (env.ENTITLEMENT_MODE !== "control-plane" || !env.CONTROL_PLANE) {
    return renderLandingPage(request, env);
  }
  // 料金が取れなくても、公開ページそのものは見せる。
  const offering = await getPlanOffering(
    env.CONTROL_PLANE,
    resolveLandingLanguage(request.headers.get("accept-language")),
  ).catch(() => {
    console.error("Failed to get the plan offering");
    return null;
  });
  return renderLandingPage(request, env, offering);
}
