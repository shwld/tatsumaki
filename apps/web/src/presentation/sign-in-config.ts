import type { Bindings } from "../index";
import {
  canSignUp,
  parseAllowedEmails,
} from "../application/usecases/decide-sign-up";
import { getAuth } from "../infrastructure/auth/better-auth";
import { D1AccessIdentities } from "../infrastructure/db/repositories/d1-access-identities";
import { hasPendingInvitationForEmail } from "../infrastructure/db/repositories/d1-sign-up-invitations";
import {
  cloudflareEmailSender,
  logSignInCodeSender,
} from "../infrastructure/email/sign-in-code-senders";
import type { SignInCodeSender } from "../application/ports/sign-in-code-sender";
import { isHostedDeployment } from "./hosted-deployment";

/** 移行が終わるまで Access JWT も受け付ける。"false" を設定したときだけ止める。 */
export function isAccessSignInEnabled(env: Bindings): boolean {
  return env.ACCESS_SIGN_IN !== "false";
}

type GoogleClient = { clientId: string; clientSecret: string };

const reported = new WeakSet<Bindings>();

function listedMethods(env: Bindings): string[] {
  // 公式ホスト版は変数にかかわらず Google だけ。ステージングとプレビューは
  // AUTH_NONPRODUCTION でメールのコードも許す(ADR-0023 §5)。
  if (isHostedDeployment(env)) {
    return env.AUTH_NONPRODUCTION === "true"
      ? ["google", "email_code"]
      : ["google"];
  }
  return (env.AUTH_METHODS ?? "email_code")
    .split(",")
    .map((method) => method.trim());
}

const reportedEmailCode = new WeakSet<Bindings>();

/** コードの送り方。メールのコードを使わないか、送れなければ null。 */
export function signInCodeSender(env: Bindings): SignInCodeSender | null {
  if (!listedMethods(env).includes("email_code")) return null;

  const kind = env.EMAIL_SENDER?.trim() || "cloudflare";
  const from = env.EMAIL_FROM?.trim();
  let problem: string;
  if (!env.AUTH_SECRET) {
    problem = "AUTH_SECRET is not set";
  } else if (kind === "log") {
    if (!isHostedDeployment(env)) return logSignInCodeSender;
    problem = "EMAIL_SENDER=log is not allowed on the hosted service";
  } else if (kind !== "cloudflare") {
    problem = "EMAIL_SENDER must be cloudflare or log";
  } else if (env.EMAIL && from) {
    return cloudflareEmailSender(env.EMAIL, from);
  } else {
    problem = "the EMAIL binding or EMAIL_FROM is not set";
  }
  // email_code は既定値なので、自前の認証を使っていない環境では黙る。
  if ((env.AUTH_SECRET || env.AUTH_METHODS) && !reportedEmailCode.has(env)) {
    reportedEmailCode.add(env);
    console.error(`Email code sign-in is disabled because ${problem}`);
  }
  return null;
}

/** Access のほかに、自前のログイン手段があるか。 */
export function hasOwnSignIn(env: Bindings): boolean {
  return googleClient(env) !== null || signInCodeSender(env) !== null;
}

/** Google でのログインに要る値。使わないか、値が欠けていれば null。 */
export function googleClient(env: Bindings): GoogleClient | null {
  if (!listedMethods(env).includes("google")) return null;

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
    accessIdentities: new D1AccessIdentities(env.DB),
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
