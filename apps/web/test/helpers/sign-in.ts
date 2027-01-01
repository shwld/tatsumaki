import { env } from "cloudflare:test";
import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { authOptions } from "../../src/infrastructure/auth/better-auth";
import { createDb } from "../../src/infrastructure/db/client";
import { D1AccessIdentities } from "../../src/infrastructure/db/repositories/d1-access-identities";
import { usersTable } from "../../src/infrastructure/db/schema/users";

type SignInOptions = {
  userId?: string;
  email?: string;
  origin?: string;
};

/** 自前のセッションを発行し、その cookie を持つヘッダーを返す。 */
export async function createSessionHeaders({
  userId = "session-user",
  email = "session@example.com",
  origin = "https://localhost",
}: SignInOptions = {}): Promise<Record<string, string>> {
  await createDb(env.DB)
    .insert(usersTable)
    .values({
      id: userId,
      displayName: userId,
      email,
      accessStatus: "allowed",
    })
    .onConflictDoNothing();

  const { AUTH_SECRET } = env as unknown as { AUTH_SECRET: string };
  const auth = betterAuth({
    ...authOptions({
      db: env.DB,
      secret: AUTH_SECRET,
      origin,
      google: null,
      canSignUp: async () => true,
      accessIdentities: new D1AccessIdentities(env.DB),
    }),
    // 利用者を直接作るので、OAuth の登録の確認は外す。
    user: undefined,
    plugins: [testUtils()],
  });
  const { test } = await auth.$context;
  if (!(await (await auth.$context).internalAdapter.findUserById(userId))) {
    await test.saveUser(test.createUser({ id: userId, email, name: userId }));
  }
  const { headers } = await test.login({ userId });
  return Object.fromEntries(headers);
}

/** 利用者(sub と email)を指定して、セッションのヘッダーを作る。 */
export function createAuthHeaders({
  sub = "github|test-user",
  email = "tester@example.com",
}: {
  sub?: string;
  email?: string;
} = {}): Promise<Record<string, string>> {
  return createSessionHeaders({ userId: sub, email });
}
