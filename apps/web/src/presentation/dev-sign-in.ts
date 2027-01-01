import type { Bindings } from "../index";
import { ensureDevAuthUser } from "../infrastructure/auth/dev-session";
import { authFor } from "./sign-in-config";
import { isHostedDeployment } from "./hosted-deployment";

/** 開発とテストの設定だけ。公式ホスト版では値があっても使わせない。 */
export function isDevLoginEnabled(env: Bindings): boolean {
  return env.DEV_LOGIN === "true" && !isHostedDeployment(env);
}

/** 指定したメールの利用者のセッション cookie を返す。使えなければ null。 */
export async function devSignInCookies(
  env: Bindings,
  origin: string,
  email: string,
  fixedId?: string,
): Promise<string[] | null> {
  const auth = isDevLoginEnabled(env) ? authFor(env, origin) : null;
  if (!auth) return null;
  const userId = await ensureDevAuthUser(env.DB, email, fixedId);
  const { headers } = await auth.api.createSessionFor({
    body: { userId },
    returnHeaders: true,
  });
  return headers.getSetCookie();
}
