import { matchRoutes } from "react-router";

export const TRACKED_ROUTE_PATTERNS = [
  "/login",
  "/invite",
  "/gift",
  "/account",
  "/install",
  "/agent-dashboard",
  "/projects",
  "/projects/new",
  "/projects/new/complete",
  "/projects/:projectId",
  "/projects/:projectId/members",
  "/projects/:projectId/members/invitations",
  "/projects/:projectId/labels",
  "/projects/:projectId/epics",
  "/projects/:projectId/epics/:labelId",
  "/projects/:projectId/story-maps",
  "/projects/:projectId/story-maps/:mapId",
  "/projects/:projectId/story-maps/:mapId/edit",
  "/projects/:projectId/invitations/:invitationId/accept",
  "/projects/:projectId/settings",
  "/projects/:projectId/api-keys",
  "/projects/:projectId/velocity",
  "/projects/:projectId/history",
  "/projects/:projectId/artifacts",
  "/projects/:projectId/artifacts/:artifactId",
  "/projects/:projectId/artifacts/:artifactId/versions/:version",
  "/projects/:projectId/planning-poker",
  "/projects/:projectId/stories/:storyNumber",
  "/projects/:projectId/stories/:storyNumber/edit",
];

/** すぐ別の画面へ移るので、表示として数えない。 */
export const REDIRECT_ROUTE_PATTERNS = [
  "/",
  "/my-work",
  "/stories/*",
  "/projects/:projectId/stories",
  "/projects/:projectId/stories/new",
  "/projects/:projectId/stories/panels",
  "/projects/:projectId/stories/backlog",
  "/projects/:projectId/stories/board",
];

const ROUTES = [...TRACKED_ROUTE_PATTERNS, ...REDIRECT_ROUTE_PATTERNS].map(
  (path) => ({ path }),
);

/** ID を含む実際のパスは計測に渡さない。リダイレクトするパスは null。 */
export function analyticsRoutePattern(pathname: string): string | null {
  const pattern = matchRoutes(ROUTES, pathname)?.[0]?.route.path;
  if (!pattern) return "/other";
  return REDIRECT_ROUTE_PATTERNS.includes(pattern) ? null : pattern;
}

export function externalReferrerOrigin(
  referrer: string,
  appOrigin: string,
): string {
  try {
    const { origin } = new URL(referrer);
    return origin === appOrigin ? "" : origin;
  } catch {
    return "";
  }
}
