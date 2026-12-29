import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router";
import { ProjectPage } from "../components/project-page";
import { Button, buttonClassName } from "../components/ui/button";
import { useAuthError } from "../contexts/auth-error-context";
import {
  useArtifactList,
  useSetArtifactArchived,
  useSetArtifactPinned,
} from "../hooks/use-artifact-queries";
import { isAuthError, isHttpStatusError } from "../lib/api-error";
import { artifactPath } from "../lib/artifact-routes";
import { FilterPopover } from "../components/filter-popover";
import { LoadingSkeleton, SkeletonList } from "../components/loading-skeleton";

export function ArtifactListScreen() {
  const { t, i18n } = useTranslation();
  const { projectId = "" } = useParams<{ projectId: string }>();
  const { notifySessionExpired } = useAuthError();
  const [searchParams, setSearchParams] = useSearchParams();
  const showArchived = searchParams.get("archived") === "true";
  const query = useArtifactList(projectId, showArchived);
  const setPinned = useSetArtifactPinned(projectId);
  const setArchived = useSetArtifactArchived(projectId);
  const archiveForbidden =
    isHttpStatusError(setArchived.error) && setArchived.error.status === 403;

  const sessionExpired =
    isHttpStatusError(query.error) && isAuthError(query.error.status);
  useEffect(() => {
    if (sessionExpired) notifySessionExpired();
  }, [sessionExpired, notifySessionExpired]);

  return (
    <ProjectPage title={t("artifactScreens.list.title")}>
      <div className="mb-2 flex justify-end">
        <FilterPopover activeCount={showArchived ? 1 : 0}>
          <label className="ui-hit-target flex items-center gap-2">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) => {
                setArchived.reset();
                setSearchParams(
                  event.target.checked ? { archived: "true" } : {},
                );
              }}
            />
            {t("artifactScreens.list.archivedTab")}
          </label>
        </FilterPopover>
      </div>
      {query.isPending ? (
        <LoadingSkeleton label={t("artifactScreens.list.loading")}>
          <SkeletonList />
        </LoadingSkeleton>
      ) : query.isError ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {t("artifactScreens.list.loadError")}
        </p>
      ) : query.data.artifacts.length === 0 ? (
        <div role="status" className="text-sm text-gray-600">
          <p>
            {t(
              showArchived
                ? "artifactScreens.list.archivedEmpty"
                : "artifactScreens.list.empty",
            )}
          </p>
          {!showArchived && (
            <p className="mt-2">
              {t("artifactScreens.list.emptyInstall")}{" "}
              <Link className="ui-link ui-focus ui-hit-target" to="/install">
                {t("artifactScreens.list.installLink")}
              </Link>
            </p>
          )}
        </div>
      ) : (
        <>
          {setPinned.isError ? (
            <p
              role="alert"
              className="mb-2 text-sm text-red-700 dark:text-red-300"
            >
              {t("artifactScreens.list.pinError")}
            </p>
          ) : null}
          {setArchived.isError ? (
            <p
              role="alert"
              className="mb-2 text-sm text-red-700 dark:text-red-300"
            >
              {t(
                archiveForbidden
                  ? "artifactScreens.list.archiveForbidden"
                  : "artifactScreens.list.archiveError",
              )}
            </p>
          ) : null}
          <ul className="divide-y divide-gray-200 border-y border-gray-200">
            {query.data.artifacts.map((artifact) => (
              <li
                key={artifact.id}
                className="flex items-center gap-2 px-2 py-1 text-sm"
              >
                {showArchived ? null : (
                  <button
                    type="button"
                    aria-pressed={artifact.pinned}
                    aria-label={t(
                      artifact.pinned
                        ? "artifactScreens.list.unpin"
                        : "artifactScreens.list.pin",
                      { title: artifact.title },
                    )}
                    disabled={setPinned.isPending}
                    className={buttonClassName(
                      { variant: "ghost", size: "icon" },
                      `shrink-0 text-lg ${
                        artifact.pinned
                          ? "enabled:text-amber-700 dark:enabled:text-amber-300"
                          : "enabled:text-[var(--color-muted)]"
                      }`,
                    )}
                    onClick={() =>
                      setPinned.mutate({
                        artifactId: artifact.id,
                        pinned: !artifact.pinned,
                      })
                    }
                  >
                    {artifact.pinned ? "★" : "☆"}
                  </button>
                )}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 wrap-anywhere">
                  <Link
                    className="ui-link ui-focus ui-hit-target inline-block min-w-0 font-medium"
                    to={artifactPath(projectId, artifact.id)}
                  >
                    {artifact.title}
                  </Link>
                  <p className="text-xs text-gray-600">
                    {artifact.latestVersion === null
                      ? t("artifactScreens.list.noVersion")
                      : t("artifactScreens.list.latestVersion", {
                          version: artifact.latestVersion,
                        })}
                    {" · "}
                    {t("artifactScreens.list.updatedAt", {
                      date: new Date(artifact.updatedAt).toLocaleString(
                        i18n.language,
                      ),
                    })}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="compact"
                  className="shrink-0"
                  type="button"
                  aria-label={t(
                    showArchived
                      ? "artifactScreens.list.restore"
                      : "artifactScreens.list.archive",
                    { title: artifact.title },
                  )}
                  disabled={setArchived.isPending}
                  onClick={() =>
                    setArchived.mutate({
                      artifactId: artifact.id,
                      archived: !showArchived,
                    })
                  }
                >
                  {t(
                    showArchived
                      ? "artifactScreens.detail.restoreAction"
                      : "artifactScreens.detail.archiveAction",
                  )}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </ProjectPage>
  );
}
