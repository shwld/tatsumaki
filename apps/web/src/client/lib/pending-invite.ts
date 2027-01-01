// 招待リンクの token は URL の fragment にあり、サーバーの returnTo には入らない。
// ログインで別のサイトを経由する間、同じタブの sessionStorage に預ける。
const KEY = "tatsumaki:pendingInvite";

export function stashPendingInvite(): void {
  const { origin, pathname, search, hash } = window.location;
  const returnTo = new URLSearchParams(search).get("returnTo");
  if (!returnTo || new URL(returnTo, origin).pathname !== "/invite") return;
  const token = hash.slice(1);
  if (!token) return;
  sessionStorage.setItem(KEY, token);
  window.history.replaceState(window.history.state, "", pathname + search);
}

/** fragment か預けた token を返し、預かりは消す。 */
export function takePendingInvite(): string {
  const stored = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return window.location.hash.slice(1) || stored || "";
}
