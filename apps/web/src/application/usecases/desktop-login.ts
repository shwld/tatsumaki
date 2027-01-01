import type { DesktopLoginCodes } from "../ports/desktop-login-codes";

/** ADR-0023 §9。ブラウザで承認してからアプリが交換するまでの時間。 */
export const DESKTOP_CODE_TTL_MS = 60_000;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const sha256 = async (value: string) =>
  base64Url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );

/** アプリの verifier を知る相手だけが使える、1 回限りのコードを作る。 */
export async function issueDesktopLoginCode(
  codes: DesktopLoginCodes,
  { userId, challenge }: { userId: string; challenge: string },
  now: number,
): Promise<string> {
  const code = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  await codes.save(
    {
      codeHash: await sha256(code),
      challenge,
      userId,
      expiresAt: now + DESKTOP_CODE_TTL_MS,
    },
    now,
  );
  return code;
}

/** コードの利用者の ID。期限切れ、使用済み、verifier の不一致は null。 */
export async function redeemDesktopLoginCode(
  codes: DesktopLoginCodes,
  { code, verifier }: { code: string; verifier: string },
  now: number,
): Promise<string | null> {
  // 不一致でもコードは使い切る。同じコードで verifier を試し直せない。
  const found = await codes.take(await sha256(code), now);
  if (!found || found.challenge !== (await sha256(verifier))) return null;
  return found.userId;
}
