export type DesktopLoginCode = {
  codeHash: string;
  challenge: string;
  userId: string;
  expiresAt: number;
};

export interface DesktopLoginCodes {
  /** 期限切れの行もここで消す。 */
  save(code: DesktopLoginCode, now: number): Promise<void>;
  /** 取り出すと同時に消すので、同じコードは 2 回使えない。 */
  take(codeHash: string, now: number): Promise<DesktopLoginCode | null>;
}
