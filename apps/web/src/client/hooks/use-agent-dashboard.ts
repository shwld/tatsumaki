import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { projectStoriesApiPath } from "../lib/story-routes";
import { parseErrorMessage } from "../lib/parse-error-message";
import type {
  AgentDashboardResponse,
  AgentDashboardStory,
} from "../types/agent-dashboard";

export const AGENT_DASHBOARD_QUERY_KEY = ["agent-dashboard"] as const;

async function fetchAgentDashboard(): Promise<AgentDashboardResponse> {
  const response = await fetch("/api/agent-dashboard");
  if (!response.ok) throw new Error("load");
  return (await response.json()) as AgentDashboardResponse;
}

/** Reloaded when opened and when the person comes back; never on a timer. */
export function useAgentDashboard() {
  const query = useQuery({
    queryKey: AGENT_DASHBOARD_QUERY_KEY,
    queryFn: fetchAgentDashboard,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  // React Query watches tab visibility only; switching windows needs this.
  const { refetch } = query;
  useEffect(() => {
    const reload = () => {
      void refetch({ cancelRefetch: false });
    };
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [refetch]);
  return query;
}

type Decision = {
  story: AgentDashboardStory;
  status: "Accepted" | "Rejected";
};

const DECIDE_ACCEPTANCE_KEY = ["decide-acceptance"] as const;

/** The stories whose Accept or Reject is on its way, and only those. */
export function useDecidingStoryIds(): Set<string> {
  return new Set(
    useMutationState({
      filters: { mutationKey: DECIDE_ACCEPTANCE_KEY, status: "pending" },
      select: (mutation) => (mutation.state.variables as Decision).story.id,
    }),
  );
}

export function useDecideAcceptance(
  onError: (message: string) => void,
  conflictMessage: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: DECIDE_ACCEPTANCE_KEY,
    mutationFn: async ({ story, status }: Decision) => {
      const response = await fetch(
        `${projectStoriesApiPath(story.projectId)}/${story.storyNumber}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          // Refused if the story moved on since it was shown.
          body: JSON.stringify({
            status,
            expected: {
              status: story.status,
              statusRevision: story.statusRevision,
            },
          }),
        },
      );
      if (response.status === 409) {
        throw new Error(conflictMessage);
      }
      if (!response.ok) {
        throw new Error(await parseErrorMessage(response));
      }
    },
    onError: (error) => onError(error.message),
    // The story's board and history change too.
    onSettled: () => queryClient.invalidateQueries(),
  });
}
