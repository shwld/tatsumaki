import type { OnboardingChallenge } from "../application/usecases/complete-onboarding";
import { CloudflareTurnstileVerifier } from "../infrastructure/turnstile/cloudflare-turnstile-verifier";
import type { Bindings } from "../index";
import { isHostedDeployment } from "./hosted-deployment";

// Hosted deployments must never register users
// without a challenge, so incomplete configuration fails closed there. Only a
// staging worker may opt out, with ONBOARDING_CHALLENGE_BYPASS=true: a bypass
// that production inherits would turn a missing secret into open registration.
export function resolveOnboardingChallenge(env: Bindings): {
  challenge: OnboardingChallenge;
  siteKey: string | null;
} {
  const siteKey = env.TURNSTILE_SITE_KEY?.trim() || null;
  const secret = env.TURNSTILE_SECRET_KEY?.trim() || null;

  if (siteKey && secret) {
    return {
      challenge: {
        kind: "enabled",
        verifier: new CloudflareTurnstileVerifier(secret),
      },
      siteKey,
    };
  }
  if (isHostedDeployment(env) && env.ONBOARDING_CHALLENGE_BYPASS !== "true") {
    return { challenge: { kind: "unavailable" }, siteKey: null };
  }
  return { challenge: { kind: "disabled" }, siteKey: null };
}
