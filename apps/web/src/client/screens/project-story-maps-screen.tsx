import { useCallback, useEffect, useState } from "react";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";

import { ProjectPage } from "../components/project-page";
import { StoryMapCreateForm } from "../components/story-map-create-form";
import { Button } from "../components/ui/button";
import { useAuthError } from "../contexts/auth-error-context";
import {
  fetchStoryMaps,
  sendStoryMapCommand,
  type StoryMapList,
} from "../lib/story-maps-api";
import { projectStoryMapPath } from "../lib/story-routes";
import type { StoryMap } from "../types/story-map";
import { LoadingSkeleton, SkeletonList } from "../components/loading-skeleton";

export function ProjectStoryMapsScreen() {
  const readOnly = useProjectReadOnly();
  const { t } = useTranslation();
  const { projectId = "" } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { notifySessionExpired } = useAuthError();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [list, setList] = useState<StoryMapList | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let ignore = false;
    setLoadError(false);
    void (async () => {
      const result = await fetchStoryMaps(projectId, includeArchived);
      if (ignore) return;
      if (!result.ok) {
        if (result.status === 401) return notifySessionExpired();
        return setLoadError(true);
      }
      setList(result.value);
    })();
    return () => {
      ignore = true;
    };
  }, [projectId, includeArchived, reloadKey, notifySessionExpired]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);
  const canEdit = list !== null && list.role !== "viewer" && !readOnly;

  const setArchived = async (map: StoryMap, archived: boolean) => {
    setActionError(null);
    const result = await sendStoryMapCommand(projectId, map.id, {
      type: "updateMap",
      archived,
    });
    if (result.ok) return reload();
    if (result.status === 401) return notifySessionExpired();
    setActionError(
      result.status === 403
        ? t("projectStoryMapsScreen.forbidden")
        : t("projectStoryMapsScreen.actionFailed"),
    );
  };

  return (
    <ProjectPage title={t("projectStoryMapsScreen.title")}>
      <p className="mb-4 text-sm text-gray-600">
        {t("projectStoryMapsScreen.description")}
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        {canEdit ? (
          <Button type="button" onClick={() => setCreating(true)}>
            {t("projectStoryMapsScreen.create")}
          </Button>
        ) : null}
        <label className="ui-hit-target flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            className="ui-field ui-focus"
            checked={includeArchived}
            onChange={(event) => setIncludeArchived(event.target.checked)}
          />
          {t("projectStoryMapsScreen.showArchived")}
        </label>
      </div>
      {creating ? (
        <StoryMapCreateForm
          projectId={projectId}
          onCancel={() => setCreating(false)}
          onCreated={(map) => navigate(projectStoryMapPath(projectId, map.id))}
        />
      ) : null}
      {actionError ? (
        <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300">
          {actionError}
        </p>
      ) : null}
      {loadError ? (
        <div role="alert" className="text-sm text-red-700 dark:text-red-300">
          <p>{t("projectStoryMapsScreen.loadError")}</p>
          <Button
            variant="secondary"
            className="mt-2"
            type="button"
            onClick={reload}
          >
            {t("projectStoryMapsScreen.retry")}
          </Button>
        </div>
      ) : !list ? (
        <LoadingSkeleton label={t("projectStoryMapsScreen.loading")}>
          <SkeletonList />
        </LoadingSkeleton>
      ) : list.storyMaps.length === 0 ? (
        <div className="text-sm text-gray-600">
          <p>{t("projectStoryMapsScreen.empty")}</p>
          {canEdit ? <p>{t("projectStoryMapsScreen.emptyCanCreate")}</p> : null}
        </div>
      ) : (
        <ul className="space-y-3">
          {list.storyMaps.map((map) => {
            return (
              <li
                key={map.id}
                className="rounded-md border border-gray-300 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={projectStoryMapPath(projectId, map.id)}
                      className="ui-link ui-focus ui-hit-target inline-block break-words font-medium"
                    >
                      {map.title}
                    </Link>
                    {map.archivedAt ? (
                      <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-xs text-gray-700">
                        {t("projectStoryMapsScreen.archivedBadge")}
                      </span>
                    ) : null}
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">
                      {map.achievementGoal ||
                        t("projectStoryMapsScreen.goalNone")}
                    </p>
                  </div>
                  {canEdit ? (
                    <Button
                      variant="secondary"
                      className="shrink-0"
                      type="button"
                      onClick={() => void setArchived(map, !map.archivedAt)}
                    >
                      {map.archivedAt
                        ? t("projectStoryMapsScreen.restore")
                        : t("projectStoryMapsScreen.archive")}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </ProjectPage>
  );
}
