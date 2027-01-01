import { useTranslation } from "react-i18next";
import { buttonClassName } from "../components/ui/button";
import { useSignInMethods } from "../hooks/use-sign-in-methods";
import { useTheme } from "../hooks/use-theme";

export function LoginScreen() {
  const { t } = useTranslation();
  useTheme();
  const accessEnabled = useSignInMethods().includes("access");

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-100 px-4">
      <div className="w-full max-w-sm space-y-4 rounded-md border border-gray-200 bg-white p-6 text-center">
        <h1 className="text-xl font-semibold text-gray-900">tatsumaki</h1>
        <p className="text-sm text-gray-600">{t("loginScreen.prompt")}</p>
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
