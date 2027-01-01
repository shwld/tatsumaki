/** Google でのログインを始める URL。戻り先の検査はサーバーが行う。 */
export function googleSignInPath(returnTo?: string | null): string {
  const path = "/api/identity/google";
  return returnTo ? `${path}?returnTo=${encodeURIComponent(returnTo)}` : path;
}
