export type AccessUser = {
  userId: string;
  /** 自前のログインの記録(auth_users)がすでにあるか。 */
  hasLogin: boolean;
  /** 停止されていない。 */
  allowed: boolean;
};

export interface AccessIdentities {
  record(userId: string, email: string, now: number): Promise<void>;
  /** そのメールを Access が証明した利用者。複数かどうかが分かる 2 件まで。 */
  findByEmail(email: string): Promise<AccessUser[]>;
}
