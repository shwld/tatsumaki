import type { Bindings } from "../index";

/**
 * サインインしていない訪問者にルート (`/`) で見せる公開ランディングページ。
 *
 * SPA のアセット (`/assets/*`) は Cloudflare Access の背後にあるため、
 * このページは外部リソースを読まない単体の HTML にする。Access で公開に
 * するのはルートだけで足りる。
 */

type Language = "ja" | "en";

const SIGN_IN_PATH = "/projects";
const REPOSITORY_URL = "https://github.com/shwld/tatsumaki";

const COPY = {
  ja: {
    title: "tatsumaki — 小さなスクラムチームのためのストーリー管理",
    tagline:
      "小さなスクラムチームのための、ストーリー中心のプロジェクト管理ツール",
    lead: "ポイント見積もり、ベロシティの追跡、バックログの完了予測で、チームの次のイテレーションを見通せます。",
    signIn: "サインイン",
    featuresHeading: "できること",
    features: [
      "Icebox / Current / Backlog のパネルでストーリーを管理し、状態を順に進める",
      "イテレーション計画と、バーンダウン・バーンアップ付きのベロシティ追跡",
      "プランニングポーカーでの見積もり",
      "エピックのタイムラインとストーリーマップでのリリース計画",
      "tm CLI や MCP クライアントからの操作と、コーディングエージェントとの連携",
    ],
    sourceCode: "ソースコード (GitHub)",
    terms: "利用規約",
    privacy: "プライバシーポリシー",
  },
  en: {
    title: "tatsumaki — story tracking for small Scrum teams",
    tagline: "A story-centered project management tool for small Scrum teams",
    lead: "Point estimation, velocity tracking, and backlog forecasting help your team see what the next iteration holds.",
    signIn: "Sign in",
    featuresHeading: "What you can do",
    features: [
      "Track stories in Icebox / Current / Backlog panels and move them through their states",
      "Iteration planning and velocity tracking with burndown and burnup charts",
      "Estimation with planning poker",
      "Epic timelines and release planning with story maps",
      "Work from the tm CLI or MCP clients, and connect coding agents",
    ],
    sourceCode: "Source code (GitHub)",
    terms: "Terms of Service",
    privacy: "Privacy Policy",
  },
} as const satisfies Record<Language, unknown>;

export function resolveLandingLanguage(
  acceptLanguage: string | null,
): Language {
  if (!acceptLanguage) return "ja";
  let best: { language: Language; quality: number } | null = null;
  for (const part of acceptLanguage.split(",")) {
    const [rawTag, ...params] = part.trim().split(";");
    const tag = rawTag.trim().toLowerCase();
    const language: Language | null =
      tag === "ja" || tag.startsWith("ja-")
        ? "ja"
        : tag === "en" || tag.startsWith("en-")
          ? "en"
          : null;
    if (!language) continue;
    const qualityParam = params
      .map((param) => param.trim())
      .find((param) => param.startsWith("q="));
    const quality = qualityParam ? Number(qualityParam.slice(2)) : 1;
    if (!Number.isFinite(quality) || quality <= 0) continue;
    if (!best || quality > best.quality) best = { language, quality };
  }
  return best?.language ?? "ja";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** 設定値の URL は https のものだけリンクにする。 */
function safeExternalUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f8fafc;--surface:#fff;--text:#0f172a;--muted:#475569;--border:#d1d5db;--primary:#37686a;--primary-hover:#294f52;--on-primary:#fff;--link:#17626a}
@media (prefers-color-scheme:dark){:root{--bg:#020617;--surface:#0f172a;--text:#e2e8f0;--muted:#cbd5e1;--border:#334155;--primary:#90bfba;--primary-hover:#add2cc;--on-primary:#020617;--link:#90bfba}}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI","Hiragino Sans","Noto Sans JP",sans-serif;background:var(--bg);color:var(--text);line-height:1.7}
main{max-width:44rem;margin:0 auto;padding:4rem 1.25rem 2rem}
h1{font-size:2.25rem;margin:0;letter-spacing:.02em}
.tagline{font-size:1.125rem;font-weight:600;margin:.5rem 0 0}
.lead{color:var(--muted);margin:1rem 0 0}
.cta{display:inline-block;margin-top:1.75rem;padding:.625rem 1.5rem;border-radius:6px;background:var(--primary);color:var(--on-primary);font-weight:600;text-decoration:none}
.cta:hover{background:var(--primary-hover)}
.cta:focus-visible,a:focus-visible{outline:2px solid var(--muted);outline-offset:2px}
section{margin-top:3rem;padding:1.25rem 1.5rem;background:var(--surface);border:1px solid var(--border);border-radius:8px}
h2{font-size:1.125rem;margin:0 0 .5rem}
ul{margin:0;padding-left:1.25rem}
li+li{margin-top:.25rem}
footer{max-width:44rem;margin:0 auto;padding:1rem 1.25rem 3rem;font-size:.875rem;color:var(--muted)}
footer a{color:var(--link)}
footer ul{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:.5rem 1.25rem}
`;

export function renderLandingPage(
  request: Request,
  env: Pick<Bindings, "TERMS_URL" | "PRIVACY_URL">,
): Response {
  const language = resolveLandingLanguage(
    request.headers.get("accept-language"),
  );
  const copy = COPY[language];
  const termsUrl = safeExternalUrl(env.TERMS_URL);
  const privacyUrl = safeExternalUrl(env.PRIVACY_URL);

  const footerLinks = [
    `<li><a href="${REPOSITORY_URL}" rel="noopener">${escapeHtml(copy.sourceCode)}</a></li>`,
    termsUrl
      ? `<li><a href="${escapeHtml(termsUrl)}" rel="noopener">${escapeHtml(copy.terms)}</a></li>`
      : "",
    privacyUrl
      ? `<li><a href="${escapeHtml(privacyUrl)}" rel="noopener">${escapeHtml(copy.privacy)}</a></li>`
      : "",
  ].join("");

  const features = copy.features
    .map((feature) => `<li>${escapeHtml(feature)}</li>`)
    .join("");

  const body = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(copy.title)}</title><meta name="description" content="${escapeHtml(copy.tagline)}"><style>${STYLE}</style></head><body><main><h1>tatsumaki</h1><p class="tagline">${escapeHtml(copy.tagline)}</p><p class="lead">${escapeHtml(copy.lead)}</p><a class="cta" href="${SIGN_IN_PATH}">${escapeHtml(copy.signIn)}</a><section aria-labelledby="features-heading"><h2 id="features-heading">${escapeHtml(copy.featuresHeading)}</h2><ul>${features}</ul></section></main><footer><ul>${footerLinks}</ul></footer></body></html>`;

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // 同じ `/` がサインイン済みならアプリを返すため、共有キャッシュに載せない。
      "cache-control": "no-store",
      vary: "Accept-Language, Cf-Access-Jwt-Assertion",
      "x-frame-options": "DENY",
      "referrer-policy": "strict-origin-when-cross-origin",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
