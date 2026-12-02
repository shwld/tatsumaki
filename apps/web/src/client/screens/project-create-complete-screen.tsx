import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Button } from "../components/ui/button";
import { useAuthError } from "../contexts/auth-error-context";
import { isAuthError } from "../lib/api-error";

const POLL_INTERVAL_MS = 2000;
const POLL_MAX_ATTEMPTS = 15;

type Phase = "waiting" | "delayed" | "denied" | "error" | "notFound";

export function ProjectCreateCompleteScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { notifySessionExpired } = useAuthError();
  const [searchParams] = useSearchParams();
  const requestId = searchParams.get("request");
  const invited = searchParams.get("from") === "gift";
  const [phase, setPhase] = useState<Phase>(requestId ? "waiting" : "notFound");
  const [round, setRound] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const check = useCallback(
    async (attempt: number, isCancelled: () => boolean): Promise<void> => {
      if (!requestId) return;
      try {
        const response = await fetch(
          `/api/project-creation-requests/${encodeURIComponent(requestId)}/complete`,
          { method: "POST" },
        );
        if (isCancelled()) return;
        if (response.status === 404) {
          setPhase("notFound");
          return;
        }
        if (response.status === 409) {
          setPhase("denied");
          return;
        }
        if (!response.ok) {
          if (isAuthError(response.status)) {
            notifySessionExpired();
            return;
          }
          setPhase("error");
          return;
        }
        const data = (await response.json()) as {
          status?: "created" | "pending";
          project?: { id: string };
        };
        if (data.status === "created" && data.project) {
          navigate(`/projects/${data.project.id}`, { replace: true });
          return;
        }
        if (attempt + 1 >= POLL_MAX_ATTEMPTS) {
          setPhase("delayed");
          return;
        }
        timerRef.current = setTimeout(
          () => void check(attempt + 1, isCancelled),
          POLL_INTERVAL_MS,
        );
      } catch {
        if (!isCancelled()) setPhase("error");
      }
    },
    [navigate, notifySessionExpired, requestId],
  );

  useEffect(() => {
    let cancelled = false;
    void check(0, () => cancelled);
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [check, round]);

  const retry = () => {
    setPhase("waiting");
    setRound((value) => value + 1);
  };

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-6">
      <div className="mx-auto max-w-xl space-y-4 rounded-md border border-gray-200 bg-white p-4 sm:p-6">
        <h1 className="text-xl font-semibold text-gray-900">
          {t("projectCreateCompleteScreen.title")}
        </h1>
        <p
          className="text-sm text-gray-700"
          role={phase === "waiting" ? "status" : "alert"}
        >
          {invited && (phase === "denied" || phase === "notFound")
            ? t("giftScreen.unavailable")
            : t(`projectCreateCompleteScreen.${phase}`)}
        </p>
        {phase === "waiting" || phase === "delayed" ? (
          <p className="text-sm text-gray-600">
            {t("projectCreateCompleteScreen.closeNotice")}
          </p>
        ) : null}
        {phase === "delayed" || phase === "error" ? (
          <Button onClick={retry}>
            {t("projectCreateCompleteScreen.retry")}
          </Button>
        ) : null}
        {phase !== "waiting" && !invited ? (
          <Link
            className="ui-link ui-focus ui-hit-target flex w-fit items-center text-sm font-medium"
            to="/projects/new"
          >
            {t("projectCreateCompleteScreen.backToCreate")}
          </Link>
        ) : null}
      </div>
    </main>
  );
}
