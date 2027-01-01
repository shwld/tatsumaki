import type { SignInCodeSender } from "../../application/ports/sign-in-code-sender";

/** Cloudflare Email Service の send_email binding のうち、使う分。 */
export type EmailBinding = {
  send(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<unknown>;
};

export function cloudflareEmailSender(
  binding: EmailBinding,
  from: string,
): SignInCodeSender {
  return {
    async sendCode(to, code) {
      await binding.send({
        from,
        to,
        subject: "tatsumaki のログインコード / Your tatsumaki sign-in code",
        text: [
          `ログインコード: ${code}`,
          "5 分間有効です。心当たりがなければ、このメールは無視してください。",
          "",
          `Your sign-in code: ${code}`,
          "It expires in 5 minutes. If you did not request it, ignore this email.",
        ].join("\n"),
      });
    },
  };
}

/** 開発とテスト用。宛先とコードをログに出す。 */
export const logSignInCodeSender: SignInCodeSender = {
  async sendCode(to, code) {
    console.log(`Sign-in code for ${to}: ${code}`);
  },
};
