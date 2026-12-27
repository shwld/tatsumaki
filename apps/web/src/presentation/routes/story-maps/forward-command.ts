import type { ActorOrigin } from "../../../domain/entities/story-timeline";
import type { ProjectMemberRole } from "../../../domain/entities/project-member";

export type StoryMapCommandSender = {
  projectId: string;
  mapId: string;
  userId: string;
  role: ProjectMemberRole;
  origin: ActorOrigin;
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
  // Header values must be ASCII, and API key names are free text.
  for (const [name, value] of [
    ["x-actor-channel", sender.origin.channel],
    ["x-agent-name", sender.origin.agentName],
    ["x-api-key-name", sender.origin.apiKeyName],
  ] as const) {
    if (value) headers.set(name, encodeURIComponent(value));
  }
  const stub = namespace.get(namespace.idFromName(sender.mapId));
  return stub.fetch(
    new Request("https://story-map/command", {
      method: "POST",
      headers,
      body,
    }),
  );
}
