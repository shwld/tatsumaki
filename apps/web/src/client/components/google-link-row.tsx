import { useEffect, useState } from "react";

const ERROR_MESSAGES: Record<string, string> = {
  account_already_linked_to_different_user:
    "この Google アカウントは別の利用者に結び付いています。",
  email_not_verified:
    "メールアドレスが確認されていない Google アカウントは使えません。",
  email_not_authoritative:
    "Gmail か Google Workspace のアドレスの Google アカウントを使ってください。",
  email_in_use:
    "このメールアドレスは別のログインで使われています。運用者に連絡してください。",
};

/** 移行期間に、今のアカウントへ Google を追加する行。 */
export function GoogleLinkRow() {
  const [state, setState] = useState<"hidden" | "available" | "linked">(
    "hidden",
  );
  // 追加に失敗すると、理由を error に付けて戻ってくる。
  const error = new URLSearchParams(window.location.search).get("error");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/identity/link-google");
        if (!response.ok) return;
        const body = (await response.json()) as {
          available?: boolean;
          linked?: boolean;
        };
        if (active && body.available) {
          setState(body.linked ? "linked" : "available");
        }
      } catch {
        // 読めなければ出さない。
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (state === "hidden") return null;
  return (
    <>
      {state === "linked" ? (
        <p className="text-xs text-gray-600">Google でも入れます。</p>
      ) : (
        <a
          href="/api/identity/link-google/start"
          className="ui-link ui-focus ui-hit-target inline-flex items-center text-xs font-medium"
        >
          Google でも入れるようにする
        </a>
      )}
      {error ? (
        <p className="text-xs text-red-700 dark:text-red-300" role="alert">
          {ERROR_MESSAGES[error] ?? "Google を追加できませんでした。"}
        </p>
      ) : null}
    </>
  );
}
