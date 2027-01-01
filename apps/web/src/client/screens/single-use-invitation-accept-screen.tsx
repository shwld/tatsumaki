import { useEffect, useState } from "react";
import { parseErrorMessage } from "../lib/parse-error-message";
import { takePendingInvite } from "../lib/pending-invite";
import { projectStoriesPath } from "../lib/story-routes";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "success"; projectId: string };

export function SingleUseInvitationAcceptScreen() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const token = takePendingInvite();
    window.history.replaceState(null, "", "/invite");
    if (!token) {
      setState({ kind: "error", message: "招待リンクが無効です。" });
      return;
    }

    let ignore = false;
    fetch("/api/invitation-links/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(await parseErrorMessage(response));
        return response.json() as Promise<{ projectId: string }>;
      })
      .then(({ projectId }) => {
        if (!ignore) setState({ kind: "success", projectId });
      })
      .catch((error: unknown) => {
        if (!ignore) {
          setState({
            kind: "error",
            message:
              error instanceof Error
                ? error.message
                : "招待の受諾に失敗しました。",
          });
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6">
      <h1 className="text-xl font-semibold">プロジェクト招待</h1>
      <p
        className={`mt-6 text-sm ${
          state.kind === "error"
            ? "text-red-700 dark:text-red-300"
            : "text-[var(--color-text)]"
        }`}
        role={state.kind === "error" ? "alert" : "status"}
      >
        {state.kind === "loading"
          ? "招待を処理しています..."
          : state.kind === "success"
            ? "招待を承認しました。プロジェクトに参加しました。"
            : state.message}
      </p>
      {state.kind === "success" ? (
        <a
          className="ui-link ui-focus ui-hit-target inline-flex items-center text-sm font-medium mt-4"
          href={projectStoriesPath(state.projectId)}
        >
          ストーリー一覧へ
        </a>
      ) : null}
    </main>
  );
}
