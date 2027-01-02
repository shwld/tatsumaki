import { memo } from "react";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import type { getWorkflowActions } from "../lib/story-status";
import type { Story, StoryStatus } from "../types/story";
import { Button } from "./ui/button";

export const StoryWorkflowActions = memo(function StoryWorkflowActions({
  story,
  workflowActions,
  onStatusChange,
  saving = false,
}: {
  story: Story;
  workflowActions: ReturnType<typeof getWorkflowActions>;
  onStatusChange: (story: Story, status: StoryStatus) => void;
  saving?: boolean;
}) {
  const readOnly = useProjectReadOnly();
  return (
    <>
      {workflowActions.map((action) => (
        <Button
          key={action.target}
          size="compact"
          variant={action.variant}
          className="max-w-full shrink-0 wrap-anywhere"
          disabled={action.disabled || readOnly || saving}
          title={action.disabledReason ?? undefined}
          onClick={() => onStatusChange(story, action.target)}
        >
          {action.label}
        </Button>
      ))}
    </>
  );
});
