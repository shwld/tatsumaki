import type { AccessIdentities, AccessUser } from "../ports/access-identities";

export type ExistingUserMatch =
  | { kind: "none" }
  | { kind: "ambiguous" }
  | ({ kind: "matched" } & AccessUser);

/** 確認済みのメールで入った人に当たる、今の利用者(ADR-0023 §7)。 */
export async function matchExistingUser(
  identities: AccessIdentities,
  email: string,
): Promise<ExistingUserMatch> {
  const [first, second] = await identities.findByEmail(email.toLowerCase());
  if (!first) return { kind: "none" };
  // どれかを選ぶと別の人のアカウントに入りうる。
  if (second) return { kind: "ambiguous" };
  return { kind: "matched", ...first };
}

/** Google の初回ログインで自動で結び付けてよい、再割り当てされないアドレス。 */
export const isGmailAddress = (email: string) =>
  /@(gmail|googlemail)\.com$/i.test(email);
