import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

export function useDecideAcceptance(onError: (message: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      story,
      status,
    }: {
      story: AgentDashboardStory;
      status: "Accepted" | "Rejected";
    }) => {
      const response = await fetch(
        `${projectStoriesApiPath(story.projectId)}/${story.storyNumber}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      if (!response.ok) {
        throw new Error(await parseErrorMessage(response));
      }
    },
    onError: (error) => onError(error.message),
    // The story's board and history change too.
    onSettled: () => queryClient.invalidateQueries(),
  });
}
