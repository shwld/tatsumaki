import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DecisionAnswer } from "../../domain/entities/story-decision";
import type { PendingDecision } from "../../domain/repositories/story-decision-repository";
import { parseErrorMessage } from "../lib/parse-error-message";

export type StoryDecisionsResponse = {
  decisions: PendingDecision[];
  canAnswer: boolean;
};

export function useStoryDecisions(projectId: string, storyNumber: number) {
  return useQuery({
    queryKey: ["story-decisions", projectId, storyNumber],
    queryFn: async (): Promise<StoryDecisionsResponse> => {
      const response = await fetch(
        `/api/projects/${projectId}/stories/${storyNumber}/decisions`,
      );
      if (!response.ok) throw new Error(await parseErrorMessage(response));
      return (await response.json()) as StoryDecisionsResponse;
    },
  });
}

export function useAnswerDecision(
  decision: PendingDecision,
  callbacks: { onSaved: () => void; onError: (message: string) => void },
  conflictMessage: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (answer: DecisionAnswer) => {
      const response = await fetch(
        `/api/projects/${decision.projectId}/decisions/${decision.number}/answer`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(answer),
        },
      );
      if (response.status === 409) throw new Error(conflictMessage);
      if (!response.ok) throw new Error(await parseErrorMessage(response));
    },
    onError: (error) => callbacks.onError(error.message),
    // The answer also shows in the story's history and on its card. The draft
    // is dropped only once the saved answer has been loaded.
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      callbacks.onSaved();
    },
    onSettled: (_data, error) => {
      if (error) void queryClient.invalidateQueries();
    },
  });
}
