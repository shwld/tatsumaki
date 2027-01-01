/** ログイン後の戻り先。同じ origin の path だけを受け付け、ほかは "/"。 */
export function safeReturnTo(
  value: string | undefined,
  origin: string,
): string {
  if (!value?.startsWith("/")) return "/";
  // "//host" や "/\host" は、解決すると別の origin になる。
  const url = new URL(value, origin);
  if (url.origin !== origin) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
