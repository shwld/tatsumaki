import { memo, useCallback } from "react";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import { useTranslation } from "react-i18next";
import { Archive, Dice5, Trash2, UserCircle, Users } from "lucide-react";
import { useToast } from "../contexts/toast-context";
import { useStoryArchive } from "../hooks/use-story-archive";
import { useStoryPatch } from "../hooks/use-story-patch";
import type { ProjectMemberProfile } from "../types/project";
import type { Story } from "../types/story";
import { useMemberDisplayName } from "../hooks/use-member-display-name";
import { canArchiveStory } from "../../domain/entities/story";
import { Avatar } from "./avatar";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type StoryAccordionSubHeaderProps = {
  onOpenPoker?: (storyId: string) => void;
  story: Story;
  memberOptions: ProjectMemberProfile[];
  onDelete?: (story: Story) => void;
  isDeleting?: boolean;
  onStoryUpdated?: (story: Story) => void;
};

function StoryAccordionSubHeaderComponent({
  story,
  memberOptions,
  onDelete,
  isDeleting = false,
  onStoryUpdated,
  onOpenPoker,
}: StoryAccordionSubHeaderProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const readOnly = useProjectReadOnly();
  const memberName = useMemberDisplayName();
  const { patchStory, isSaving } = useStoryPatch(
    story.projectId,
    String(story.storyNumber),
    onStoryUpdated,
    { getOptimisticBaseStory: () => story },
  );

  const handleOwnerToggle = useCallback(
    async (memberId: string, checked: boolean) => {
      const next = checked
        ? [...story.ownerIds, memberId]
        : story.ownerIds.filter((id) => id !== memberId);
      await patchStory({ ownerIds: next });
    },
    [story.ownerIds, patchStory],
  );

  const handleRequesterChange = useCallback(
    async (memberId: string | null) => {
      await patchStory({ requesterId: memberId });
    },
    [patchStory],
  );

  const owners = memberOptions.filter((m) => story.ownerIds.includes(m.id));
  const requester = memberOptions.find((m) => m.id === story.requesterId);

  const changeArchive = useStoryArchive(story, onStoryUpdated);

  if (story.archivedAt) return null;

  return (
    <div className="flex items-center gap-2 px-3 py-1.5">
      {/* Owner popover */}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={t("storyAccordion.subHeader.changeOwners")}
            className="ui-focus ui-hit-target flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-gray-100"
          >
            {owners.length > 0 ? (
              <span className="flex -space-x-1">
                {owners.slice(0, 3).map((owner) => (
                  <Avatar
                    key={owner.id}
                    displayName={memberName(owner)}
                    avatarUrl={owner.avatarUrl}
                    gravatarUrl={owner.gravatarUrl}
                    size="sm"
                  />
                ))}
                {owners.length > 3 && (
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-medium text-gray-600">
                    +{owners.length - 3}
                  </span>
                )}
              </span>
            ) : (
              <Users className="h-4 w-4 text-gray-500" />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent className="max-h-56 w-52 overflow-y-auto">
          <p className="mb-2 text-xs font-medium text-gray-600">
            {t("storyAccordion.subHeader.owners")}
          </p>
          {memberOptions.length === 0 ? (
            <p className="text-xs text-gray-500">
              {t("storyAccordion.subHeader.noCandidates")}
            </p>
          ) : (
            <div className="space-y-1">
              {memberOptions.map((member) => {
                const checked = story.ownerIds.includes(member.id);
                return (
                  <label
                    key={member.id}
                    className="ui-hit-target flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-gray-700 hover:bg-gray-100"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isSaving || readOnly}
                      onChange={(e) =>
                        void handleOwnerToggle(member.id, e.target.checked)
                      }
                      className="ui-field ui-focus h-3.5 w-3.5"
                    />
                    <Avatar
                      displayName={memberName(member)}
                      avatarUrl={member.avatarUrl}
                      gravatarUrl={member.gravatarUrl}
                      size="sm"
                    />
                    <span className="truncate">{memberName(member)}</span>
                  </label>
                );
              })}
            </div>
          )}
        </PopoverContent>
      </Popover>

      {/* Requester popover */}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={t("storyAccordion.subHeader.changeRequester")}
            className="ui-focus ui-hit-target flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-gray-100"
          >
            {requester ? (
              <Avatar
                displayName={memberName(requester)}
                avatarUrl={requester.avatarUrl}
                gravatarUrl={requester.gravatarUrl}
                size="sm"
              />
            ) : (
              <UserCircle className="h-4 w-4 text-gray-500" />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent className="max-h-56 w-52 overflow-y-auto">
          <p className="mb-2 text-xs font-medium text-gray-600">
            {t("storyAccordion.subHeader.requester")}
          </p>
          <div className="space-y-1">
            <label className="ui-hit-target flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-gray-700 hover:bg-gray-100">
              <input
                type="radio"
                name={`requester-${story.id}`}
                checked={story.requesterId === null}
                disabled={isSaving || readOnly}
                onChange={() => void handleRequesterChange(null)}
                className="ui-field ui-focus h-3.5 w-3.5"
              />
              <span className="text-gray-500">
                {t("storyAccordion.subHeader.unset")}
              </span>
            </label>
            {memberOptions.map((member) => (
              <label
                key={member.id}
                className="ui-hit-target flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-gray-700 hover:bg-gray-100"
              >
                <input
                  type="radio"
                  name={`requester-${story.id}`}
                  checked={story.requesterId === member.id}
                  disabled={isSaving || readOnly}
                  onChange={() => void handleRequesterChange(member.id)}
                  className="ui-field ui-focus h-3.5 w-3.5"
                />
                <Avatar
                  displayName={memberName(member)}
                  avatarUrl={member.avatarUrl}
                  gravatarUrl={member.gravatarUrl}
                  size="sm"
                />
                <span className="truncate">{memberName(member)}</span>
              </label>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      <Button
        variant="ghost"
        size="compact"
        type="button"
        title={t("storyAccordion.subHeader.openPlanningPoker")}
        onClick={() => onOpenPoker?.(story.id)}
      >
        <Dice5 className="h-3.5 w-3.5" />
      </Button>

      <Button
        variant="ghost"
        size="compact"
        className="ml-auto"
        type="button"
        title={
          canArchiveStory(story.status)
            ? t("storyAccordion.subHeader.archive")
            : t("storyAccordion.subHeader.archiveUnavailable")
        }
        disabled={!canArchiveStory(story.status) || readOnly}
        onClick={() => {
          void changeArchive(true)
            .then(() =>
              showToast("success", t("storyAccordion.subHeader.archived"), {
                label: t("storyAccordion.subHeader.undo"),
                run: () => {
                  void changeArchive(false).catch(() =>
                    showToast(
                      "error",
                      t("storyAccordion.subHeader.archiveFailed"),
                    ),
                  );
                },
              }),
            )
            .catch(() =>
              showToast("error", t("storyAccordion.subHeader.archiveFailed")),
            );
        }}
      >
        <Archive className="h-3.5 w-3.5" />
      </Button>

      {/* Delete button */}
      {onDelete ? (
        <Button
          variant="ghost"
          size="compact"
          type="button"
          title={t("storyAccordion.subHeader.deleteStory")}
          disabled={isDeleting || readOnly}
          onClick={() => onDelete(story)}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      ) : null}
    </div>
  );
}

export const StoryAccordionSubHeader = memo(StoryAccordionSubHeaderComponent);
