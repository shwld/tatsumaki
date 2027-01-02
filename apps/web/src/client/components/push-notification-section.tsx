import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  disablePush,
  enablePush,
  fetchPushPublicKey,
  isPushRegistered,
  isWebPushSupported,
} from "../lib/web-push";
import { Button } from "./ui/button";

type State =
  | { status: "loading" | "unavailable" | "unsupported" | "denied" }
  | { status: "failed" }
  | { status: "off" | "on"; publicKey: string };

async function loadState(): Promise<State> {
  const publicKey = await fetchPushPublicKey();
  if (!publicKey) return { status: "unavailable" };
  if (!isWebPushSupported()) return { status: "unsupported" };
  if (Notification.permission === "denied") return { status: "denied" };
  const on =
    Notification.permission === "granted" && (await isPushRegistered());
  return { status: on ? "on" : "off", publicKey };
}

export function PushNotificationSection() {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ status: "loading" });
  const [isSaving, setIsSaving] = useState(false);
  const [hasSaveError, setHasSaveError] = useState(false);

  useEffect(() => {
    let active = true;
    loadState()
      .catch((): State => ({ status: "failed" }))
      .then((next) => {
        if (active) setState(next);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggle = async (publicKey: string, turnOn: boolean) => {
    setIsSaving(true);
    setHasSaveError(false);
    try {
      if (turnOn) {
        // Asked only here, on the click, which some browsers require.
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          if (permission === "denied") setState({ status: "denied" });
          return;
        }
        await enablePush(publicKey);
      } else {
        await disablePush();
      }
      setState({ status: turnOn ? "on" : "off", publicKey });
    } catch {
      setHasSaveError(true);
    } finally {
      setIsSaving(false);
    }
  };

  if (state.status === "loading") return null;

  return (
    <section className="space-y-2 rounded-md border border-gray-200 bg-white p-2">
      <div className="space-y-1">
        <h2 className="text-xs font-semibold text-gray-900">
          {t("pushNotificationSection.title")}
        </h2>
        <p className="text-sm text-gray-600">
          {t("pushNotificationSection.description")}
        </p>
      </div>

      {state.status === "unavailable" ||
      state.status === "unsupported" ||
      state.status === "denied" ? (
        <p className="text-sm text-gray-600" role="status">
          {t(`pushNotificationSection.${state.status}`)}
        </p>
      ) : null}

      {state.status === "failed" ? (
        <p className="text-sm text-red-700 dark:text-red-300" role="alert">
          {t("pushNotificationSection.loadError")}
        </p>
      ) : null}

      {state.status === "on" ? (
        <p className="text-sm text-gray-900" role="status">
          {t("pushNotificationSection.enabled")}
        </p>
      ) : null}

      {hasSaveError ? (
        <p className="text-sm text-red-700 dark:text-red-300" role="alert">
          {t("pushNotificationSection.saveError")}
        </p>
      ) : null}

      {state.status === "on" || state.status === "off" ? (
        <Button
          variant={state.status === "on" ? "secondary" : "primary"}
          disabled={isSaving}
          onClick={() => {
            void toggle(state.publicKey, state.status === "off");
          }}
        >
          {isSaving
            ? t("pushNotificationSection.saving")
            : state.status === "on"
              ? t("pushNotificationSection.disable")
              : t("pushNotificationSection.enable")}
        </Button>
      ) : null}
    </section>
  );
}
