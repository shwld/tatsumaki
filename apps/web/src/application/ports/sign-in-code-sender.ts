/** ログイン用のコードを宛先に届ける。届けられなければ例外。 */
export type SignInCodeSender = {
  sendCode(to: string, code: string): Promise<void>;
};
