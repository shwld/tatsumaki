import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { buttonClassName } from "./ui/button";

const ERROR_KEYS: Record<string, string> = {
  invalid_email: "loginScreen.emailCode.errors.invalidEmail",
  rate_limited: "loginScreen.emailCode.errors.rateLimited",
  invalid_code: "loginScreen.emailCode.errors.invalidCode",
  expired_code: "loginScreen.emailCode.errors.expired",
  too_many_attempts: "loginScreen.emailCode.errors.tooManyAttempts",
  signup_not_allowed: "loginScreen.errors.notAllowed",
  google_account: "loginScreen.emailCode.errors.googleAccount",
  account_ambiguous: "loginScreen.errors.accountAmbiguous",
  link_required: "loginScreen.errors.linkRequired",
};

const INPUT_CLASS =
  "ui-focus w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";

/** メールを入力してコードを受け取り、そのコードでログインする。 */
export function EmailCodeSignIn({
  returnTo,
  onSignedIn = (path) => window.location.assign(path),
}: {
  returnTo: string | null;
  onSignedIn?: (path: string) => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(path: string, body: object) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as {
        error?: string;
        redirectTo?: string;
      };
      if (response.ok) return result;
      setError(
        ERROR_KEYS[result.error ?? ""] ?? "loginScreen.emailCode.errors.failed",
      );
    } catch {
      setError("loginScreen.emailCode.errors.failed");
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!sent) {
      if (await post("/api/identity/email-code", { email })) setSent(true);
      return;
    }
    const result = await post("/api/identity/email-code/verify", {
      email,
      code,
      ...(returnTo ? { returnTo } : {}),
    });
    if (result?.redirectTo) onSignedIn(result.redirectTo);
  }

  return (
    <form className="space-y-3 text-left" onSubmit={submit}>
      <label className="block text-xs font-medium text-gray-700">
        {t("loginScreen.emailCode.email")}
        <input
          type="email"
          autoComplete="email"
          required
          readOnly={sent}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={`${INPUT_CLASS} mt-1`}
        />
      </label>
      {sent ? (
        <>
          <p className="text-xs text-gray-600" role="status">
            {t("loginScreen.emailCode.sent")}
          </p>
          <label className="block text-xs font-medium text-gray-700">
            {t("loginScreen.emailCode.code")}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className={`${INPUT_CLASS} mt-1`}
            />
          </label>
        </>
      ) : null}
      {error ? (
        <p className="text-sm text-red-700 dark:text-red-300" role="alert">
          {t(error)}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className={buttonClassName(undefined, "w-full")}
      >
        {t(
          sent ? "loginScreen.emailCode.submit" : "loginScreen.emailCode.send",
        )}
      </button>
      {sent ? (
        <button
          type="button"
          className="ui-link ui-focus ui-hit-target text-xs font-medium"
          onClick={() => {
            setSent(false);
            setCode("");
            setError(null);
          }}
        >
          {t("loginScreen.emailCode.restart")}
        </button>
      ) : null}
    </form>
  );
}
