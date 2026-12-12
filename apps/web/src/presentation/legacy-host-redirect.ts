import type { Bindings } from "../index";

/**
 * 旧ホストは、保存済みの base_url を持つ CLI のために API と OAuth を直接
 * 配信し続ける。POST はリダイレクトでメソッドと Authorization を失うため、
 * 飛ばすのはブラウザ向けの GET / HEAD だけにする。
 */
const SERVED_ON_LEGACY_HOST_PREFIXES = [
  "/oauth",
  "/programmatic-api",
  "/.well-known",
];

function isServedOnLegacyHost(pathname: string): boolean {
  return SERVED_ON_LEGACY_HOST_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function redirectLegacyHost(
  request: Request,
  env: Pick<Bindings, "LEGACY_APP_ORIGIN" | "CANONICAL_APP_ORIGIN">,
): Response | null {
  const { LEGACY_APP_ORIGIN: legacy, CANONICAL_APP_ORIGIN: canonical } = env;
  if (!legacy || !canonical) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const url = new URL(request.url);
  if (url.origin !== legacy || isServedOnLegacyHost(url.pathname)) return null;

  const target = new URL(canonical);
  target.pathname = url.pathname;
  target.search = url.search;
  return Response.redirect(target.toString(), 308);
}
