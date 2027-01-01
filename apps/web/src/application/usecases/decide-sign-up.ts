export type SignUpPolicy = {
  /** 公式ホスト版は誰でも登録できる(ADR-0011)。 */
  openRegistration: boolean;
  /** アドレス、または "@ドメイン"。 */
  allowedEmails: readonly string[];
};

export function parseAllowedEmails(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");
}

/**
 * ADR-0023 §5: セルフホストは、許可したメールか有効な招待がある人だけが
 * 新しく登録できる。
 */
export async function canSignUp(
  email: string,
  policy: SignUpPolicy,
  hasPendingInvitation: (email: string) => Promise<boolean>,
): Promise<boolean> {
  if (policy.openRegistration) return true;
  const address = email.trim().toLowerCase();
  const domain = address.slice(address.lastIndexOf("@"));
  if (
    policy.allowedEmails.some((entry) => entry === address || entry === domain)
  ) {
    return true;
  }
  return hasPendingInvitation(address);
}
