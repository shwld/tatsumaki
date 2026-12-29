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
import { FilterPopover } from "../components/filter-popover";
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
      <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
        {canEdit ? (
          <Button
            type="button"
            size="compact"
            onClick={() => setCreating(true)}
          >
            {t("projectStoryMapsScreen.create")}
          </Button>
        ) : null}
        <FilterPopover activeCount={includeArchived ? 1 : 0}>
          <label className="ui-hit-target flex items-center gap-2">
            <input
              type="checkbox"
              className="ui-field ui-focus"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            {t("projectStoryMapsScreen.showArchived")}
          </label>
        </FilterPopover>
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
        <ul className="divide-y divide-gray-200 border-y border-gray-200">
          {list.storyMaps.map((map) => {
            return (
              <li key={map.id} className="px-2 py-1 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 wrap-anywhere">
                    <Link
                      to={projectStoryMapPath(projectId, map.id)}
                      className="ui-link ui-focus ui-hit-target inline-block min-w-0 font-medium"
                    >
                      {map.title}
                    </Link>
                    {map.archivedAt ? (
                      <span className="shrink-0 rounded bg-gray-200 px-1.5 py-0.5 text-xs text-gray-700">
                        {t("projectStoryMapsScreen.archivedBadge")}
                      </span>
                    ) : null}
                    <p className="min-w-0 flex-1 basis-40 truncate text-xs text-gray-600">
                      {map.achievementGoal ||
                        t("projectStoryMapsScreen.goalNone")}
                    </p>
                  </div>
                  {canEdit ? (
                    <Button
                      variant="secondary"
                      size="compact"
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
