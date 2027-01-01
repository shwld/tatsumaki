import type { Bindings } from "../index";
import {
  canSignUp,
  parseAllowedEmails,
} from "../application/usecases/decide-sign-up";
import { getAuth } from "../infrastructure/auth/better-auth";
import { hasPendingInvitationForEmail } from "../infrastructure/db/repositories/d1-sign-up-invitations";
import { isHostedDeployment } from "./hosted-deployment";

/** 移行が終わるまで Access JWT も受け付ける。"false" を設定したときだけ止める。 */
export function isAccessSignInEnabled(env: Bindings): boolean {
  return env.ACCESS_SIGN_IN !== "false";
}

type GoogleClient = { clientId: string; clientSecret: string };

const reported = new WeakSet<Bindings>();

/** Google でのログインに要る値。使わないか、値が欠けていれば null。 */
export function googleClient(env: Bindings): GoogleClient | null {
  // 公式ホスト版の手段は、変数にかかわらず Google だけ(ADR-0023 §5)。
  const methods = isHostedDeployment(env)
    ? ["google"]
    : (env.AUTH_METHODS ?? "email_code")
        .split(",")
        .map((method) => method.trim());
  if (!methods.includes("google")) return null;

  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (clientId && clientSecret && env.AUTH_SECRET) {
    return { clientId, clientSecret };
  }
  if (!reported.has(env)) {
    reported.add(env);
    const missing = [
      clientId ? null : "GOOGLE_CLIENT_ID",
      clientSecret ? null : "GOOGLE_CLIENT_SECRET",
      env.AUTH_SECRET ? null : "AUTH_SECRET",
    ].filter(Boolean);
    console.error(
      `Google sign-in is disabled because these are not set: ${missing.join(", ")}`,
    );
  }
  return null;
}

/** この origin 向けの Better Auth。AUTH_SECRET が無ければ null。 */
export function authFor(env: Bindings, origin: string) {
  const secret = env.AUTH_SECRET;
  if (!secret) return null;
  return getAuth(env, origin, () => ({
    db: env.DB,
    secret,
    origin,
    google: googleClient(env),
    canSignUp: (email) =>
      canSignUp(
        email,
        {
          openRegistration: isHostedDeployment(env),
          allowedEmails: parseAllowedEmails(env.AUTH_ALLOWED_EMAILS),
        },
        (address) => hasPendingInvitationForEmail(env.DB, address),
      ),
  }));
}
