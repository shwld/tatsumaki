/** ログイン後の戻り先。同じ origin の path だけを受け付け、ほかは "/"。 */
export function safeReturnTo(
  value: string | undefined,
  origin: string,
): string {
  if (!value?.startsWith("/")) return "/";
  // "//host" や "/\host" は、解決すると別の origin になる。
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return "/";
  }
  // "/.//host" は同じ origin でも path が "//host" になり、開くと別の site に出る。
  if (url.origin !== origin || url.pathname.startsWith("//")) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
