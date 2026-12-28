import { computeGravatarHash } from "./gravatar";

/** How the client shows a project member's name and avatar. */
export async function toMemberProfile(user: {
  id: string;
  displayName: string | null;
  email: string;
}) {
  return {
    displayName: user.displayName,
    avatarUrl: `/api/auth/users/${user.id}/avatar`,
    gravatarUrl: `https://gravatar.com/avatar/${await computeGravatarHash(user.email)}?d=404`,
  };
}
