import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { EmailCodeSignIn } from "../components/email-code-sign-in";
import { buttonClassName } from "../components/ui/button";
import { useSignInMethods } from "../hooks/use-sign-in-methods";
import { useTheme } from "../hooks/use-theme";
import { googleSignInPath } from "../lib/google-sign-in-path";
import { stashPendingInvite } from "../lib/pending-invite";

function signInErrorKey(error: string) {
  if (error === "signup_not_allowed") return "loginScreen.errors.notAllowed";
  if (error === "email_not_verified") return "loginScreen.errors.unverified";
  if (error === "email_not_authoritative") {
    return "loginScreen.errors.notAuthoritative";
  }
  if (error === "account_not_linked") return "loginScreen.errors.notLinked";
  if (error === "account_ambiguous") {
    return "loginScreen.errors.accountAmbiguous";
  }
  if (error === "link_required") return "loginScreen.errors.linkRequired";
  if (error === "email_in_use") return "loginScreen.errors.notLinked";
  return "loginScreen.errors.failed";
}

export function LoginScreen() {
  const { t } = useTranslation();
  useTheme();
  useEffect(stashPendingInvite, []);
  const methods = useSignInMethods();
  const accessEnabled = methods.includes("access");
  const params = new URLSearchParams(window.location.search);
  // Google でのログインに失敗すると、理由を error に付けて戻ってくる。
  const error = params.get("error");

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-100 px-4">
      <div className="w-full max-w-sm space-y-4 rounded-md border border-gray-200 bg-white p-6 text-center">
        <h1 className="text-xl font-semibold text-gray-900">tatsumaki</h1>
        <p className="text-sm text-gray-600">{t("loginScreen.prompt")}</p>
        {error ? (
          <p className="text-sm text-red-700 dark:text-red-300" role="alert">
            {t(signInErrorKey(error))}
          </p>
        ) : null}
        {methods.includes("google") ? (
          <a
            href={googleSignInPath(params.get("returnTo"))}
            className={buttonClassName(
              accessEnabled ? { variant: "secondary" } : undefined,
              "w-full",
            )}
          >
            {t("loginScreen.google")}
          </a>
        ) : null}
        {methods.includes("email_code") ? (
          <EmailCodeSignIn returnTo={params.get("returnTo")} />
        ) : null}
        {accessEnabled ? (
          <>
            <a
              href="/cdn-cgi/access/login"
              className={buttonClassName(undefined, "w-full")}
            >
              {t("loginScreen.login")}
            </a>

            <section className="rounded-md border border-gray-200 bg-gray-50 p-4 text-left">
              <h2 className="text-base font-semibold text-gray-900">
                {t("loginScreen.passwordReset.title")}
              </h2>
              <p className="mt-1 text-xs text-gray-600">
                {t("loginScreen.passwordReset.body")}
              </p>
              <a
                href="/cdn-cgi/access/login"
                className="ui-link ui-focus ui-hit-target mt-2 inline-flex items-center text-xs font-medium"
              >
                {t("loginScreen.passwordReset.action")}
              </a>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
