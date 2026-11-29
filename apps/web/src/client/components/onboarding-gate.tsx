import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PageTitle } from "./page-title";
import { Button } from "./ui/button";
import { useTheme } from "../hooks/use-theme";
import { OnboardingScreen } from "../screens/onboarding-screen";
import type { OnboardingState } from "../types/onboarding";

type GateState =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "onboarding"; state: OnboardingState }
  | { kind: "error" };

function LoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  useTheme();

  return (
    <div className="p-4 text-sm" role="alert">
      <p className="text-red-700 dark:text-red-300">
        {t("onboardingScreen.loadError")}
      </p>
      <Button variant="secondary" className="mt-2" onClick={onRetry}>
        {t("onboardingScreen.retry")}
      </Button>
    </div>
  );
}

// The server is the source of truth: until onboarding completes, every other
// API answers 403 ONBOARDING_REQUIRED, so the gate only decides what to render.
export function OnboardingGate({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<GateState>({ kind: "loading" });

  const load = useCallback(async (isCancelled: () => boolean) => {
    try {
      const response = await fetch("/api/onboarding");
      if (!response.ok) throw new Error(String(response.status));
      const state = (await response.json()) as OnboardingState;
      if (!isCancelled()) {
        setGate(
          state.completed ? { kind: "ready" } : { kind: "onboarding", state },
        );
      }
    } catch {
      if (!isCancelled()) setGate({ kind: "error" });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [load]);

  if (gate.kind === "ready") return <>{children}</>;
  if (gate.kind === "onboarding") {
    return (
      <PageTitle titleKey="onboardingScreen.title">
        <OnboardingScreen
          state={gate.state}
          onCompleted={() => setGate({ kind: "ready" })}
        />
      </PageTitle>
    );
  }
  if (gate.kind === "error") {
    return (
      <LoadError
        onRetry={() => {
          setGate({ kind: "loading" });
          void load(() => false);
        }}
      />
    );
  }
  return null;
}
