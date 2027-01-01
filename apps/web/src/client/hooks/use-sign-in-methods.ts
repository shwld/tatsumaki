import { useEffect, useState } from "react";

export type SignInMethod = "access" | "google" | "email_code";

// 応答を待つ間と読めないときは、移行期間の既定である Access を出す。
const DEFAULT_METHODS: SignInMethod[] = ["access"];

/** サーバーで有効になっているログイン手段。 */
export function useSignInMethods(): SignInMethod[] {
  const [methods, setMethods] = useState(DEFAULT_METHODS);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/identity/methods");
        if (!response.ok) return;
        const body: unknown = await response.json();
        const next = (body as { methods?: unknown }).methods;
        if (active && Array.isArray(next)) {
          setMethods(
            next.filter((method): method is SignInMethod =>
              ["access", "google", "email_code"].includes(method),
            ),
          );
        }
      } catch {
        // 既定のまま表示する。
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return methods;
}
