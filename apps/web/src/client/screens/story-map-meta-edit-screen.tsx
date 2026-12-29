import { useEffect, useRef, useState, type FormEvent } from "react";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";

import { ProjectPage } from "../components/project-page";
import { Button, buttonClassName } from "../components/ui/button";
import { projectStoryMapPath, projectStoryMapsPath } from "../lib/story-routes";
import { useStoryMapDetail } from "../lib/use-story-map-detail";
import {
  STORY_MAP_GOAL_MAX,
  STORY_MAP_TITLE_MAX,
} from "../../shared/story-map-limits";
import { LoadingSkeleton, SkeletonForm } from "../components/loading-skeleton";

const inputClass =
  "ui-field ui-focus ui-hit-target rounded-md border border-gray-300 px-3 py-2 text-sm w-full text-gray-900";

function MetaForm({
  map,
  busy,
  cancelTo,
  onInvalid,
  onSave,
}: {
  map: { title: string; achievementGoal: string };
  busy: boolean;
  cancelTo: string;
  onInvalid: () => void;
  onSave: (patch: { title?: string; achievementGoal?: string }) => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(map.title);
  const [goal, setGoal] = useState(map.achievementGoal);
  const saved = useRef({ title: map.title, goal: map.achievementGoal });

  // A reload after a failed command or another editor's change must not
  // replace a draft the user has not saved.
  useEffect(() => {
    const previous = saved.current;
    saved.current = { title: map.title, goal: map.achievementGoal };
    setTitle((draft) => (draft === previous.title ? map.title : draft));
    setGoal((draft) => (draft === previous.goal ? map.achievementGoal : draft));
  }, [map.title, map.achievementGoal]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() === "") return onInvalid();
    // Only what this editor changed, so a save does not restore a field
    // someone else edited meanwhile.
    onSave({
      ...(title !== map.title ? { title } : {}),
      ...(goal !== map.achievementGoal ? { achievementGoal: goal } : {}),
    });
  };

  return (
    <form onSubmit={submit} className="mb-2 space-y-2">
      <label className="block text-sm text-gray-700">
        {t("storyMapEditScreen.titleLabel")}
        <input
          className={`mt-1 ${inputClass}`}
          value={title}
          disabled={busy}
          maxLength={STORY_MAP_TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="block text-sm text-gray-700">
        {t("storyMapEditScreen.goalLabel")}
        <textarea
          className={`mt-1 ${inputClass}`}
          rows={3}
          value={goal}
          disabled={busy}
          maxLength={STORY_MAP_GOAL_MAX}
          onChange={(event) => setGoal(event.target.value)}
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? t("storyMapEditScreen.saving") : t("storyMapEditScreen.save")}
        </Button>
        <Link
          to={cancelTo}
          className={buttonClassName({ variant: "secondary" })}
        >
          {t("storyMapEditScreen.cancel")}
        </Link>
      </div>
    </form>
  );
}

export function StoryMapMetaEditScreen() {
  const readOnly = useProjectReadOnly();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { projectId = "", mapId = "" } = useParams<{
    projectId: string;
    mapId: string;
  }>();
  const { detail, loadError, reload, run, busy, message, setMessage } =
    useStoryMapDetail(projectId, mapId);
  const routeKey = `${projectId}/${mapId}`;
  const currentRoute = useRef(routeKey);
  useEffect(() => {
    currentRoute.current = routeKey;
    return () => {
      currentRoute.current = "";
    };
  }, [routeKey]);

  const detailPath = projectStoryMapPath(projectId, mapId);
  const back = (
    <Link
      to={detailPath}
      className="ui-link ui-focus ui-hit-target mb-2 inline-flex items-center text-xs"
    >
      {t("storyMapEditScreen.backToMap")}
    </Link>
  );

  if (loadError) {
    return (
      <ProjectPage title={t("projectStoryMapsScreen.title")}>
        <Link
          to={projectStoryMapsPath(projectId)}
          className="ui-link ui-focus ui-hit-target mb-2 inline-flex items-center text-xs"
        >
          {t("storyMapEditScreen.back")}
        </Link>
        <div role="alert" className="text-sm text-red-700 dark:text-red-300">
          <p>{t("storyMapEditScreen.loadError")}</p>
          <Button
            variant="secondary"
            className="mt-2"
            type="button"
            onClick={reload}
          >
            {t("storyMapEditScreen.retry")}
          </Button>
        </div>
      </ProjectPage>
    );
  }
  if (!detail) {
    return (
      <ProjectPage title={t("projectStoryMapsScreen.title")}>
        {back}
        <LoadingSkeleton label={t("storyMapEditScreen.loading")}>
          <SkeletonForm fields={2} />
        </LoadingSkeleton>
      </ProjectPage>
    );
  }

  const { map } = detail.structure;
  const archived = map.archivedAt !== null;
  const canEdit = detail.role !== "viewer";

  const messageEl = message ? (
    <p
      role={message.kind === "error" ? "alert" : "status"}
      className={`mb-3 text-sm ${message.kind === "error" ? "text-red-700 dark:text-red-300" : "text-gray-700"}`}
    >
      {message.text}
    </p>
  ) : null;

  // Which map this is, for the views without a title field.
  const mapName = (
    <p className="mb-2 text-sm font-semibold wrap-anywhere text-gray-900">
      {map.title}
    </p>
  );

  if (!canEdit) {
    return (
      <ProjectPage title={map.title}>
        {back}
        {mapName}
        <p className="mb-2 text-sm text-gray-700">
          {t("storyMapEditScreen.viewerNotice")}
        </p>
      </ProjectPage>
    );
  }

  const saveMetadata = (patch: { title?: string; achievementGoal?: string }) =>
    void run({ type: "updateMap", ...patch }, null).then((ok) => {
      if (ok && currentRoute.current === routeKey) void navigate(detailPath);
    });

  return (
    <ProjectPage title={map.title}>
      {back}
      {messageEl}
      {archived ? (
        <>
          {mapName}
          <p className="mb-2 text-sm text-gray-700">
            {t("storyMapEditScreen.archivedNotice")}
          </p>
        </>
      ) : (
        <MetaForm
          key={map.id}
          map={map}
          busy={busy || readOnly}
          cancelTo={detailPath}
          onInvalid={() =>
            setMessage({
              kind: "error",
              text: t("storyMapEditScreen.titleRequired"),
            })
          }
          onSave={saveMetadata}
        />
      )}
      <Button
        variant="secondary"
        type="button"
        disabled={busy || readOnly}
        onClick={() =>
          !readOnly &&
          void run({ type: "updateMap", archived: !archived }, null)
        }
      >
        {archived
          ? t("storyMapEditScreen.restore")
          : t("storyMapEditScreen.archive")}
      </Button>
    </ProjectPage>
  );
}
