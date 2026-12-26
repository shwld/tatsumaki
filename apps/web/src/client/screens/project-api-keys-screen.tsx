import { FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  API_KEY_EXPIRY_DAYS,
  API_KEY_SCOPES,
  DEFAULT_API_KEY_EXPIRY_DAYS,
  isApiKeyExpired,
  type ApiKeyExpiryDays,
  type ApiKeyScope,
} from "../../domain/entities/project-api-key";
import { PermissionDenied } from "../components/permission-denied";
import { ProjectSection } from "../components/project-section";
import { ProjectPage } from "../components/project-page";
import { Button } from "../components/ui/button";
import { useAuthError } from "../contexts/auth-error-context";
import { isAuthError, isForbiddenError } from "../lib/api-error";
import { parseErrorMessage } from "../lib/parse-error-message";
import { projectApiKeysApiPath } from "../lib/story-routes";
import { useParams } from "react-router";
import { LoadingSkeleton, SkeletonList } from "../components/loading-skeleton";

type ProjectApiKey = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  lastUsedAt: string | null;
  createdAt: string;
  expiresAt: string | null;
};

type ProjectApiKeysResponse = {
  apiKeys?: ProjectApiKey[];
};

type IssuedApiKeyResponse = {
  apiKey?: ProjectApiKey;
  rawKey?: string;
};

const SCOPE_I18N_KEY = {
  cli: "cli",
  "story:write": "storyWrite",
  "story:read": "storyRead",
  "artifact:write": "artifactWrite",
  "artifact:read": "artifactRead",
} as const satisfies Record<ApiKeyScope, string>;

const EXPIRY_I18N_KEY = {
  30: "days30",
  90: "days90",
  365: "days365",
} as const satisfies Record<ApiKeyExpiryDays, string>;

type RequestError =
  | {
      key:
        | "projectIdMissing"
        | "loadFailed"
        | "nameRequired"
        | "scopeRequired"
        | "issueFailed"
        | "revokeFailed";
    }
  | { message: string };

const DEFAULT_SCOPES: ApiKeyScope[] = ["story:write"];

export function ProjectApiKeysScreen() {
  const { t, i18n } = useTranslation();
  const { projectId } = useParams<{ projectId: string }>();
  const { notifySessionExpired } = useAuthError();
  const [apiKeys, setApiKeys] = useState<ProjectApiKey[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] =
    useState<ApiKeyScope[]>(DEFAULT_SCOPES);
  const [expiresInDays, setExpiresInDays] = useState<ApiKeyExpiryDays>(
    DEFAULT_API_KEY_EXPIRY_DAYS,
  );
  const artifactReadRef = useRef<HTMLInputElement>(null);
  const [forbidden, setForbidden] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<RequestError | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isIssuing, setIsIssuing] = useState(false);
  const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null);
  const [issuedRawKey, setIssuedRawKey] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) {
      setIsLoading(false);
      setRequestError({ key: "projectIdMissing" });
      return;
    }

    let ignore = false;

    const run = async () => {
      try {
        const response = await fetch(projectApiKeysApiPath(projectId));
        if (!response.ok) {
          if (!ignore && isAuthError(response.status)) {
            notifySessionExpired();
            return;
          }
          if (!ignore && isForbiddenError(response.status)) {
            setForbidden(await parseErrorMessage(response));
            return;
          }
          if (!ignore) {
            setRequestError({ message: await parseErrorMessage(response) });
          }
          return;
        }

        const data = (await response.json()) as ProjectApiKeysResponse;
        if (!ignore) {
          setApiKeys(Array.isArray(data.apiKeys) ? data.apiKeys : []);
        }
      } catch {
        if (!ignore) {
          setRequestError({ key: "loadFailed" });
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    };

    run();
    return () => {
      ignore = true;
    };
  }, [projectId, notifySessionExpired]);

  const handleIssueApiKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!projectId || isIssuing) {
      return;
    }

    const trimmedName = newKeyName.trim();
    if (trimmedName.length === 0) {
      setRequestError({ key: "nameRequired" });
      return;
    }
    if (newKeyScopes.length === 0) {
      setRequestError({ key: "scopeRequired" });
      return;
    }

    setIsIssuing(true);
    setRequestError(null);
    setIssuedRawKey(null);

    try {
      const response = await fetch(projectApiKeysApiPath(projectId), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          scopes: newKeyScopes,
          expiresInDays,
        }),
      });

      if (!response.ok) {
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (isForbiddenError(response.status)) {
          setForbidden(await parseErrorMessage(response));
          return;
        }
        setRequestError({ message: await parseErrorMessage(response) });
        return;
      }

      const data = (await response.json()) as IssuedApiKeyResponse;
      if (data.apiKey) {
        setApiKeys((current) => [data.apiKey as ProjectApiKey, ...current]);
      }
      setIssuedRawKey(data.rawKey ?? null);
      setNewKeyName("");
      setNewKeyScopes(DEFAULT_SCOPES);
      setExpiresInDays(DEFAULT_API_KEY_EXPIRY_DAYS);
    } catch {
      setRequestError({ key: "issueFailed" });
    } finally {
      setIsIssuing(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    if (!projectId || revokingKeyId) {
      return;
    }

    setRevokingKeyId(keyId);
    setRequestError(null);

    try {
      const response = await fetch(
        `${projectApiKeysApiPath(projectId)}/${encodeURIComponent(keyId)}`,
        {
          method: "DELETE",
        },
      );

      if (!response.ok) {
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (isForbiddenError(response.status)) {
          setForbidden(await parseErrorMessage(response));
          return;
        }
        setRequestError({ message: await parseErrorMessage(response) });
        return;
      }

      setApiKeys((current) => current.filter((key) => key.id !== keyId));
    } catch {
      setRequestError({ key: "revokeFailed" });
    } finally {
      setRevokingKeyId(null);
    }
  };

  const toggleScope = (scope: ApiKeyScope, checked: boolean) => {
    setNewKeyScopes((current) =>
      API_KEY_SCOPES.filter((candidate) =>
        candidate === scope ? checked : current.includes(candidate),
      ),
    );
  };

  const needsArtifactRead =
    newKeyScopes.includes("artifact:write") &&
    !newKeyScopes.includes("artifact:read");

  const scopeNames = (scopes: ApiKeyScope[]) =>
    scopes
      .map((scope) =>
        t(`projectApiKeysScreen.scopes.${SCOPE_I18N_KEY[scope]}.name`),
      )
      .join(t("projectApiKeysScreen.list.scopeSeparator"));

  const formatDateTime = (value: string) =>
    new Date(value).toLocaleString(i18n.language);

  if (forbidden) {
    return <PermissionDenied message={forbidden} />;
  }

  return (
    <ProjectPage title={t("projectApiKeysScreen.title")}>
      <div className="space-y-6">
        {requestError ? (
          <p className="text-sm text-red-700 dark:text-red-300" role="alert">
            {"key" in requestError
              ? t(`projectApiKeysScreen.errors.${requestError.key}`)
              : requestError.message}
          </p>
        ) : null}

        {issuedRawKey ? (
          <ProjectSection
            title={t("projectApiKeysScreen.issued.title")}
            tone="notice"
          >
            <p className="mt-2 text-sm text-yellow-900 dark:text-yellow-200">
              {t("projectApiKeysScreen.issued.description")}
            </p>
            <code className="mt-3 block break-all rounded bg-yellow-100 p-2 text-xs text-yellow-900 dark:bg-yellow-900 dark:text-yellow-100">
              {issuedRawKey}
            </code>
          </ProjectSection>
        ) : null}

        <ProjectSection title={t("projectApiKeysScreen.form.title")}>
          <form className="mt-3 space-y-4" onSubmit={handleIssueApiKey}>
            <fieldset>
              <legend className="text-sm font-medium text-gray-900">
                {t("projectApiKeysScreen.form.scopes")}
              </legend>
              <div className="mt-2 space-y-2">
                {API_KEY_SCOPES.map((scope) => {
                  const key = SCOPE_I18N_KEY[scope];
                  const nameId = `api-key-scope-${key}-name`;
                  const descriptionId = `api-key-scope-${key}-description`;
                  return (
                    <label
                      key={scope}
                      className="ui-hit-target flex items-start gap-3"
                    >
                      <input
                        ref={
                          scope === "artifact:read"
                            ? artifactReadRef
                            : undefined
                        }
                        type="checkbox"
                        className="ui-field ui-focus mt-0.5 size-4 shrink-0"
                        aria-labelledby={nameId}
                        aria-describedby={descriptionId}
                        checked={newKeyScopes.includes(scope)}
                        onChange={(event) =>
                          toggleScope(scope, event.target.checked)
                        }
                      />
                      <span className="min-w-0">
                        <span
                          id={nameId}
                          className="block text-sm text-gray-900"
                        >
                          {t(`projectApiKeysScreen.scopes.${key}.name`)}
                        </span>
                        <span
                          id={descriptionId}
                          className="block text-xs text-gray-600"
                        >
                          {t(`projectApiKeysScreen.scopes.${key}.description`)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <div role="status">
                {needsArtifactRead ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <p className="text-sm text-gray-700">
                      {t("projectApiKeysScreen.form.artifactReadPrompt")}
                    </p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        toggleScope("artifact:read", true);
                        // このボタンは押すと消えるので、フォーカスを残す。
                        artifactReadRef.current?.focus();
                      }}
                    >
                      {t("projectApiKeysScreen.form.addArtifactRead")}
                    </Button>
                  </div>
                ) : null}
              </div>
            </fieldset>

            <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
              {t("projectApiKeysScreen.form.expiry")}
              <select
                className="ui-field ui-focus ui-hit-target rounded-md border border-gray-300 px-3 py-2 text-sm font-normal"
                value={expiresInDays}
                onChange={(event) =>
                  setExpiresInDays(
                    Number(event.target.value) as ApiKeyExpiryDays,
                  )
                }
              >
                {API_KEY_EXPIRY_DAYS.map((days) => (
                  <option key={days} value={days}>
                    {t(
                      `projectApiKeysScreen.form.expiryOptions.${EXPIRY_I18N_KEY[days]}`,
                    )}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="api-key-name">
                {t("projectApiKeysScreen.form.name")}
              </label>
              <input
                id="api-key-name"
                type="text"
                value={newKeyName}
                onChange={(event) => setNewKeyName(event.target.value)}
                placeholder={t("projectApiKeysScreen.form.namePlaceholder")}
                className="ui-field ui-focus ui-hit-target rounded-md border border-gray-300 px-3 py-2 text-sm min-w-0 flex-1"
              />
              <Button type="submit" disabled={isIssuing}>
                {isIssuing
                  ? t("projectApiKeysScreen.form.submitting")
                  : t("projectApiKeysScreen.form.submit")}
              </Button>
            </div>
          </form>
        </ProjectSection>

        <ProjectSection title={t("projectApiKeysScreen.list.title")}>
          {isLoading ? (
            <LoadingSkeleton
              label={t("projectApiKeysScreen.list.loading")}
              className="mt-4"
            >
              <SkeletonList rows={2} />
            </LoadingSkeleton>
          ) : apiKeys.length === 0 ? (
            <p className="mt-3 text-sm text-gray-600">
              {t("projectApiKeysScreen.list.empty")}
            </p>
          ) : null}

          {apiKeys.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {apiKeys.map((key) => (
                <li
                  key={key.id}
                  className="rounded-md border border-gray-200 p-3 text-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 break-words">
                      <p className="font-medium text-gray-900">{key.name}</p>
                      <p className="mt-1 text-gray-600">
                        prefix: {key.keyPrefix}
                      </p>
                      <p className="mt-1 text-gray-600">
                        {t("projectApiKeysScreen.list.scopes", {
                          scopes: scopeNames(key.scopes),
                        })}
                      </p>
                      <p className="mt-1 text-gray-600">
                        {t("projectApiKeysScreen.list.createdAt", {
                          date: formatDateTime(key.createdAt),
                        })}
                      </p>
                      <p className="mt-1 text-gray-600">
                        {t("projectApiKeysScreen.list.expiresAt", {
                          date: key.expiresAt
                            ? formatDateTime(key.expiresAt)
                            : t("projectApiKeysScreen.list.noExpiry"),
                        })}
                        {isApiKeyExpired(key, new Date()) ? (
                          <span className="ml-2 font-medium text-red-700 dark:text-red-300">
                            {t("projectApiKeysScreen.list.expired")}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-gray-600">
                        {t("projectApiKeysScreen.list.lastUsedAt", {
                          date: key.lastUsedAt
                            ? formatDateTime(key.lastUsedAt)
                            : t("projectApiKeysScreen.list.neverUsed"),
                        })}
                      </p>
                    </div>
                    <Button
                      variant="danger"
                      className="shrink-0"
                      onClick={() => handleRevokeApiKey(key.id)}
                      disabled={revokingKeyId === key.id}
                    >
                      {revokingKeyId === key.id
                        ? t("projectApiKeysScreen.list.revoking")
                        : t("projectApiKeysScreen.list.revoke")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </ProjectSection>
      </div>
    </ProjectPage>
  );
}
