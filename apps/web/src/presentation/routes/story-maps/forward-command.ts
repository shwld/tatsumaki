import type { ProjectMemberRole } from "../../../domain/entities/project-member";

export type StoryMapCommandSender = {
  projectId: string;
  mapId: string;
  userId: string;
  role: ProjectMemberRole;
  agentName?: string;
};

/**
 * Sends `{ opId, command }` to the map's Durable Object. The caller must have
 * checked that the sender is a member and the map belongs to the project.
 */
export function forwardStoryMapCommand(
  namespace: DurableObjectNamespace,
  sender: StoryMapCommandSender,
  body: string,
): Promise<Response> {
  const headers = new Headers({
    "content-type": "application/json",
    "x-user-id": sender.userId,
    "x-member-role": sender.role,
    "x-project-id": sender.projectId,
    "x-map-id": sender.mapId,
  });
  if (sender.agentName) headers.set("x-agent-name", sender.agentName);
  const stub = namespace.get(namespace.idFromName(sender.mapId));
  return stub.fetch(
    new Request("https://story-map/command", {
      method: "POST",
      headers,
      body,
    }),
  );
}
