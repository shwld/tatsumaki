import type { PlanOffering } from "../application/ports/plan-offering";
import type { Bindings } from "../index";
import {
  ANALYTICS_CSP_SOURCES,
  ANALYTICS_REFERRER_POLICY,
  gtmContainerMeta,
  resolveGtmContainerId,
} from "./analytics";

/**
 * サインインしていない訪問者にルート (`/`) で見せる公開ランディングページ。
 *
 * SPA のアセット (`/assets/*`) は Cloudflare Access の背後にあるため、
 * このページは外部リソースを読まない単体の HTML にする。Access で公開に
 * するのはルートだけで足りる(アクセス解析を有効にする場合は、
 * `ANALYTICS_SCRIPT_PATH` も公開する)。画面のイメージは HTML と CSS で描いた模型で、
 * ロゴ (ストーリー #548 の案 A「スタック」) も SVG で埋め込む。
 */

type Language = "ja" | "en";

const SIGN_IN_PATH = "/projects";
const ANALYTICS_SCRIPT_PATH = "/assets/landing-analytics.js";
const REPOSITORY_URL = "https://github.com/shwld/tatsumaki";

type BoardCard = {
  points: number;
  title: string;
  tone?: "accepted" | "delivered" | "finished";
  actions?: readonly string[];
  number?: string;
};

type BoardIteration = {
  start: string;
  cards: readonly BoardCard[];
};

function sumPoints(cards: readonly BoardCard[]) {
  return cards.reduce((sum, card) => sum + card.points, 0);
}

const COPY = {
  ja: {
    title: "tatsumaki — 小さなスクラムチームのためのストーリー管理",
    description:
      "ポイント見積もり、ベロシティの追跡、バックログの完了予測。小さなスクラムチームのための、ストーリー中心のプロジェクト管理ツールです。",
    nav: { board: "ボード", velocity: "ベロシティ", agents: "AI 連携" },
    signIn: "サインイン",
    viewOnGitHub: "GitHub で見る",
    eyebrow: "小さなスクラムチームのための、ストーリー管理",
    headline: ["未来を見通し", "プロジェクトをそだてる。"],
    lead: "ストーリーをポイントで見積もり、ひとつずつ進めていく。積み重ねたベロシティから、プロジェクトがこの先どう進むかを tatsumaki が見通します。",
    board: {
      project: "モバイルオーダー",
      tabs: ["ストーリー", "ベロシティ", "エピック", "ストーリーマップ"],
      current: "Current",
      backlog: "Backlog",
      startLabel: "開始",
      currentIterations: [
        {
          start: "2026-11-30",
          cards: [
            {
              points: 5,
              number: "#19",
              title: "保存したカードで支払える",
              tone: "accepted",
            },
            {
              points: 1,
              title: "住所入力欄がキーボードに隠れる不具合を直す",
              tone: "delivered",
              actions: ["Accept", "Reject"],
            },
            {
              points: 3,
              title: "準備ができたら通知する",
              actions: ["Deliver"],
            },
            {
              points: 5,
              title: "会員登録せずに購入できる",
              tone: "finished",
              actions: ["Finish"],
            },
            {
              points: 2,
              title: "支払い時にチップを追加できる",
              actions: ["Start"],
            },
          ],
        },
      ],
      backlogIterations: [
        {
          start: "2026-12-14",
          cards: [
            { points: 3, title: "Apple Pay で支払える", actions: ["Start"] },
            {
              points: 5,
              title: "受け取り時刻を予約できる",
              actions: ["Start"],
            },
            {
              points: 8,
              title: "2枚のカードに分けて支払える",
              actions: ["Start"],
            },
          ],
        },
        {
          start: "2026-12-28",
          cards: [
            {
              points: 3,
              title: "初回起動時にチュートリアルを表示する",
              actions: ["Start"],
            },
            {
              points: 2,
              title: "お知らせ通知を停止できる",
              actions: ["Start"],
            },
          ],
        },
      ],
    },
    velocity: {
      kicker: "VELOCITY",
      heading: ["実績から", "見通す。"],
      body: "Accept したストーリーのポイントからベロシティを計算します。バーンダウン・バーンアップで、計画とのずれにすぐ気づけます。",
      points: [
        "ベロシティに合わせて、バックログをイテレーションに自動で割り振る",
        "稼働率を変えて、休暇や繁忙期の計画を調整する",
        "エピックのタイムラインとストーリーマップでリリースを計画する",
      ],
      average: "平均ベロシティ",
      forecast: "バックログの完了予測",
      forecastValue: "2/8",
      forecastBar: "予測",
      poker: "プランニングポーカーで、チームの見積もりをそろえる",
    },
    agents: {
      kicker: "AI AGENTS · MCP",
      heading: ["コーディングエージェントと", "同じボードを使う。"],
      body: "MCP サーバーを内蔵しています。AI エージェントがストーリーを読み、作り、状態を進めます。誰が操作したかは履歴に残ります。",
      points: [
        "OAuth で接続",
        "ストーリー・ラベル・エピックの読み書き",
        "エージェントの操作は履歴で区別して表示",
      ],
      request: "#26 の受け取り時刻予約、実装できたので Finish にして",
      answer:
        "#26「受け取り時刻を予約できる」を Finished にしました。次の Backlog は #27「2枚のカードに分けて支払える」(8 pt) です。",
    },
    cli: {
      kicker: "CLI",
      heading: ["ターミナルから", "ストーリーを動かす。"],
      body: "`tm` CLI でストーリーの一覧・作成・状態変更ができます。リポジトリに `tatsumaki.toml` を置けば、プロジェクトを指定せずに操作できます。",
      rows: [
        "#21  3pt  Started    準備ができたら通知する",
        "#22  5pt  Finished   会員登録せずに購入できる",
        "#23  2pt  Unstarted  支払い時にチップを追加できる",
      ],
    },
    closing: {
      heading: "オープンソースで、セルフホストもできます",
      body: "tatsumaki のソースコードは GitHub で公開しています。Cloudflare 上に、自分たちのチームの環境を立てて使えます。",
    },
    terms: "利用規約",
    privacy: "プライバシーポリシー",
  },
  en: {
    title: "tatsumaki — story tracking for small Scrum teams",
    description:
      "Point estimation, velocity tracking, and backlog forecasting. A story-centered project management tool for small Scrum teams.",
    nav: { board: "Board", velocity: "Velocity", agents: "AI agents" },
    signIn: "Sign in",
    viewOnGitHub: "View on GitHub",
    eyebrow: "Story tracking for small Scrum teams",
    headline: ["See further.", "Grow your project."],
    lead: "Estimate stories in points and move them forward one by one. tatsumaki turns the velocity you build up into a view of where your project is heading.",
    board: {
      project: "Mobile Order",
      tabs: ["Stories", "Velocity", "Epics", "Story map"],
      current: "Current",
      backlog: "Backlog",
      startLabel: "Starts",
      currentIterations: [
        {
          start: "2026-11-30",
          cards: [
            {
              points: 5,
              number: "#19",
              title: "Pay with a saved card",
              tone: "accepted",
            },
            {
              points: 1,
              title: "Fix the address field hidden by the keyboard",
              tone: "delivered",
              actions: ["Accept", "Reject"],
            },
            {
              points: 3,
              title: "Notify when the order is ready",
              actions: ["Deliver"],
            },
            {
              points: 5,
              title: "Check out without an account",
              tone: "finished",
              actions: ["Finish"],
            },
            { points: 2, title: "Add a tip at checkout", actions: ["Start"] },
          ],
        },
      ],
      backlogIterations: [
        {
          start: "2026-12-14",
          cards: [
            { points: 3, title: "Pay with Apple Pay", actions: ["Start"] },
            { points: 5, title: "Schedule a pickup time", actions: ["Start"] },
            {
              points: 8,
              title: "Split a payment across two cards",
              actions: ["Start"],
            },
          ],
        },
        {
          start: "2026-12-28",
          cards: [
            {
              points: 3,
              title: "Show a tutorial on first launch",
              actions: ["Start"],
            },
            { points: 2, title: "Mute announcements", actions: ["Start"] },
          ],
        },
      ],
    },
    velocity: {
      kicker: "VELOCITY",
      heading: ["See further", "from what you've shipped."],
      body: "Velocity comes from the points of accepted stories. Burndown and burnup charts show you early when the plan starts to drift.",
      points: [
        "The backlog is split into iterations to match your velocity",
        "Adjust utilization for holidays and busy weeks",
        "Plan releases with an epic timeline and story maps",
      ],
      average: "Average velocity",
      forecast: "Backlog forecast",
      forecastValue: "Feb 8",
      forecastBar: "Plan",
      poker: "Align your team's estimates with planning poker",
    },
    agents: {
      kicker: "AI AGENTS · MCP",
      heading: ["Share the board", "with your coding agents."],
      body: "tatsumaki has a built-in MCP server. AI agents read stories, create them, and move them forward, and the history shows who did what.",
      points: [
        "Connect over OAuth",
        "Read and write stories, labels, and epics",
        "Agent actions are marked in the history",
      ],
      request: "#26 pickup scheduling is done, please mark it Finished",
      answer:
        'I marked #26 "Schedule a pickup time" as Finished. Next in the backlog is #27 "Split a payment across two cards" (8 pt).',
    },
    cli: {
      kicker: "CLI",
      heading: ["Move stories", "from your terminal."],
      body: "List, create, and update stories with the `tm` CLI. Put a `tatsumaki.toml` in your repository and you no longer need to pass the project.",
      rows: [
        "#21  3pt  Started    Notify when the order is ready",
        "#22  5pt  Finished   Check out without an account",
        "#23  2pt  Unstarted  Add a tip at checkout",
      ],
    },
    closing: {
      heading: "Open source, and self-hostable",
      body: "The source code of tatsumaki is on GitHub. Run your own team's instance on Cloudflare.",
    },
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

/** エスケープしたうえで、`code` の部分だけ <code> にする。 */
function withInlineCode(value: string) {
  return escapeHtml(value).replace(/`([^`]+)`/g, "<code>$1</code>");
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

/** tatsumaki のロゴ (案 A「スタック」、ストーリー #548)。色は currentColor に従う。 */
const LOGO_RECTS = `<rect x="2" y="3.5" width="20" height="4.5" rx="2.25"/><rect x="8" y="10" width="13" height="4.5" rx="2.25"/><rect x="8.25" y="16.5" width="7" height="4.5" rx="2.25"/>`;

function logoMark(className: string) {
  return `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${LOGO_RECTS}</svg>`;
}

// ルート以外は Access の背後にあるため、favicon はファイルを参照せず埋め込む。
const FAVICON_HREF = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#37686a"/><g transform="translate(4 4)" fill="#ffffff">${LOGO_RECTS}</g></svg>`)}`;

const CARD_TONE_CLASS: Record<NonNullable<BoardCard["tone"]>, string> = {
  accepted: " acc",
  delivered: " del",
  finished: " fin",
};

function renderCard(card: BoardCard) {
  const tone = card.tone ? CARD_TONE_CLASS[card.tone] : "";
  const number = card.number
    ? `<span class="n">${escapeHtml(card.number)}</span>`
    : "";
  const actions = (card.actions ?? [])
    .map(
      (action) =>
        `<span class="st${action === "Reject" ? " rj" : ""}">${escapeHtml(action)}</span>`,
    )
    .join("");
  return `<div class="card${tone}"><div class="r"><span class="pt">${card.points}</span>${actions}${number}</div><div class="t">${escapeHtml(card.title)}</div></div>`;
}

function renderColumn(
  name: string,
  startLabel: string,
  iterations: readonly BoardIteration[],
) {
  const count = iterations.reduce((sum, it) => sum + it.cards.length, 0);
  const total = iterations.reduce((sum, it) => sum + sumPoints(it.cards), 0);
  const body = iterations
    .map(
      (iteration) =>
        `<div class="iter"><span>${escapeHtml(startLabel)}: ${escapeHtml(iteration.start)}</span><span>${sumPoints(iteration.cards)} pt</span></div>${iteration.cards.map(renderCard).join("")}`,
    )
    .join("");
  return `<div><div class="col-h"><span>${escapeHtml(name)}<span class="cnt">${count}</span></span><small>${total} pt</small></div>${body}</div>`;
}

function renderList(items: readonly string[]) {
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderHeading(tag: "h1" | "h2", lines: readonly [string, string]) {
  return `<${tag}>${escapeHtml(lines[0])}<br><em>${escapeHtml(lines[1])}</em></${tag}>`;
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f8fafc;--surface:#fff;--text:#0f172a;--muted:#475569;--faint:#94a3b8;--border:#d1d5db;--primary:#37686a;--primary-hover:#294f52;--on-primary:#fff;--link:#17626a;--soft:#e6efee;--chip:#f1f5f9;--acc:#ecfdf5;--acc-b:#a7f3d0;--del:#fefce8;--del-b:#fde68a;--fin:#eff6ff;--fin-b:#bfdbfe;--term:#0b1220;--term-t:#d1e7e4;--orange:#f59e0b}
@media (prefers-color-scheme:dark){:root{--bg:#020617;--surface:#0f172a;--text:#e2e8f0;--muted:#cbd5e1;--faint:#64748b;--border:#334155;--primary:#90bfba;--primary-hover:#add2cc;--on-primary:#0f172a;--link:#90bfba;--soft:#10272a;--chip:#1e293b;--acc:#052e1f;--acc-b:#065f46;--del:#2b2405;--del-b:#854d0e;--fin:#0b1d3a;--fin-b:#1e40af;--term:#000;--term-t:#cfe5e2}}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI","Hiragino Sans","Noto Sans JP",sans-serif;background:var(--bg);color:var(--text);line-height:1.7}
a{color:var(--link)}
a:focus-visible{outline:2px solid var(--muted);outline-offset:2px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;background:var(--chip);border-radius:4px;padding:.05rem .3rem}
.wrap{max-width:72rem;margin:0 auto;padding:0 1.5rem}
.top{display:flex;align-items:center;justify-content:space-between;padding:1.1rem 0}
.brand{display:flex;align-items:center;gap:.55rem;font-weight:800;font-size:1.15rem;color:var(--text);text-decoration:none}
.logo{width:26px;height:26px;color:var(--primary)}
nav{display:flex;gap:1.5rem;align-items:center;font-size:.9rem}
nav a{color:var(--muted);text-decoration:none}
.btn{display:inline-block;padding:.7rem 1.4rem;border-radius:8px;font-weight:700;text-decoration:none;white-space:nowrap}
.btn-sm{padding:.45rem 1rem;font-size:.9rem}
.btn-primary{background:var(--primary);color:var(--on-primary)}.btn-primary:hover{background:var(--primary-hover)}
.btn-ghost{border:1px solid var(--border);color:var(--text);background:var(--surface)}
.hero{text-align:center;padding:3.5rem 0 0}
.eyebrow{display:inline-block;font-size:.8rem;font-weight:700;color:var(--primary);background:var(--soft);padding:.25rem .8rem;border-radius:999px}
h1{font-size:3rem;line-height:1.25;margin:1rem 0 0;letter-spacing:.01em}
h1 em,h2 em{font-style:normal}
h1 em{background:linear-gradient(90deg,var(--primary),#5b9a8f);-webkit-background-clip:text;background-clip:text;color:transparent}
.lead{color:var(--muted);font-size:1.1rem;max-width:40rem;margin:1.1rem auto 0}
.actions{display:flex;justify-content:center;flex-wrap:wrap;gap:.75rem;margin-top:1.8rem}
.window{margin:3rem auto 0;max-width:62rem;background:var(--surface);border:1px solid var(--border);border-radius:14px;box-shadow:0 30px 60px -24px rgb(15 23 42 / .35);overflow:hidden;text-align:left}
.titlebar{display:flex;gap:.4rem;padding:.6rem .8rem;border-bottom:1px solid var(--border);background:var(--chip)}
.titlebar i{width:10px;height:10px;border-radius:50%;background:var(--border)}
.appnav{display:flex;align-items:center;gap:1.2rem;padding:.6rem 1rem;border-bottom:1px solid var(--border);font-size:.8rem;overflow:hidden;white-space:nowrap}
.appnav .logo{width:18px;height:18px;color:var(--text);flex-shrink:0}
.appnav b{font-size:.9rem}
.appnav span{color:var(--link);text-decoration:underline}
.appnav span.on{color:var(--text);font-weight:700;text-decoration:none}
.board{display:grid;grid-template-columns:1fr 1fr;gap:.8rem;padding:.8rem;background:var(--bg)}
.col-h{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:.9rem;padding:.2rem .3rem .5rem}
.col-h small{color:var(--muted);font-weight:500}
.cnt{margin-left:.35rem;background:var(--chip);border-radius:999px;padding:0 .45rem;font-size:.75rem}
.card{border:1px solid var(--border);border-radius:6px;padding:.45rem .6rem;background:var(--surface);margin-bottom:.4rem}
.card.acc{background:var(--acc);border-color:var(--acc-b)}.card.del{background:var(--del);border-color:var(--del-b)}.card.fin{background:var(--fin);border-color:var(--fin-b)}
.r{display:flex;gap:.4rem;align-items:center;font-size:.72rem}
.pt{border:1px solid var(--muted);border-radius:4px;padding:0 .35rem;font-weight:700}
.st{background:var(--primary);color:var(--on-primary);border-radius:4px;padding:0 .4rem;font-weight:700}
.st.rj{background:#b91c1c;color:#fff}
.n{background:var(--chip);border-radius:4px;padding:0 .3rem;color:var(--muted)}
.t{font-size:.82rem;font-weight:600;margin-top:.15rem}
.iter{font-size:.7rem;color:var(--muted);padding:.1rem .3rem .35rem;display:flex;justify-content:space-between}
.section{display:grid;grid-template-columns:1fr 1.1fr;gap:3.5rem;align-items:center;padding:5rem 0 0}
.section.rev{grid-template-columns:1.1fr 1fr}.section.rev .text{order:2}
.kicker{font-size:.8rem;font-weight:800;color:var(--primary);letter-spacing:.08em}
h2{font-size:1.8rem;line-height:1.35;margin:.4rem 0 0}
.text p{color:var(--muted);margin:.9rem 0 0}
.text ul{margin:1rem 0 0;padding:0;list-style:none}
.text li{padding-left:1.6rem;position:relative;margin-top:.4rem}
.text li::before{content:"";position:absolute;left:0;top:.5em;width:.9rem;height:.5rem;border-left:2px solid var(--primary);border-bottom:2px solid var(--primary);transform:rotate(-45deg)}
.visual{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:1.25rem;box-shadow:0 16px 40px -24px rgb(15 23 42 / .3)}
.chart-h{display:flex;justify-content:space-between;font-size:.8rem;color:var(--muted)}
.chart-h b{color:var(--text);font-size:1.6rem}
.chart text{fill:var(--muted);font-size:10px}
.poker{display:flex;gap:.6rem;justify-content:center;margin-top:1rem}
.pc{width:52px;height:74px;border-radius:8px;border:1px solid var(--border);display:grid;place-items:center;font-weight:800;font-size:1.3rem;background:var(--surface)}
.pc.sel{background:var(--primary);color:var(--on-primary);transform:translateY(-8px);border-color:var(--primary)}
.caption{text-align:center;font-size:.8rem;color:var(--muted);margin:.6rem 0 0}
.chat{display:grid;gap:.7rem;font-size:.88rem}
.msg{padding:.6rem .85rem;border-radius:12px;max-width:85%}
.msg.me{justify-self:end;background:var(--primary);color:var(--on-primary);border-bottom-right-radius:4px}
.msg.ai{background:var(--chip);border-bottom-left-radius:4px}
.tool{font-size:.75rem;color:var(--muted);border:1px dashed var(--border);border-radius:8px;padding:.4rem .7rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.term{background:var(--term);color:var(--term-t);border-radius:12px;padding:1rem 1.2rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.8rem;line-height:1.75;overflow:auto;white-space:pre}
.term .p{color:#7dd3c0}.term .d{color:#8b9bb0}
.pricing{padding:5rem 0 0;text-align:center}
.plans{display:flex;flex-wrap:wrap;justify-content:center;gap:1rem;margin:1.5rem 0 0;padding:0;list-style:none}
.plans li{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:1.25rem 1.75rem;min-width:16rem}
.plans b{display:block;font-size:1.25rem;margin-top:.4rem}
.pricing p{color:var(--muted);font-size:.9rem;max-width:40rem;margin:.9rem auto 0}
.closing{margin:6rem 0 0;padding:3.5rem 2rem;border-radius:20px;text-align:center;background:linear-gradient(135deg,#37686a,#1f4446);color:#f1f7f6}
.closing h2{color:#fff}.closing p{opacity:.85;margin:.6rem auto 1.6rem;max-width:36rem}
.closing .btn-light{background:#fff;color:#1f4446}
.closing .btn-outline{border:1px solid rgb(255 255 255 / .6);color:#fff}
.closing a:focus-visible{outline-color:#fff}
footer{padding:2rem 0 3rem;font-size:.85rem;color:var(--muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:1rem}
footer ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.5rem 1.25rem}
@media (max-width:56rem){h1{font-size:min(2.1rem,6.8vw)}h2{font-size:1.5rem}.section,.section.rev{grid-template-columns:1fr;gap:1.75rem;padding-top:3.5rem}.section.rev .text{order:0}.board{grid-template-columns:1fr}.board>div+div{display:none}nav a:not(.btn){display:none}}
`;

function renderPricing(offering: PlanOffering) {
  const plans = offering.plans
    .map(
      (plan) =>
        `<li><span>${escapeHtml(plan.label)}</span><b>${escapeHtml(plan.price)}</b></li>`,
    )
    .join("");
  const notes = offering.notes
    .map((note) => `<p>${escapeHtml(note)}</p>`)
    .join("");
  return `<section class="pricing" id="pricing"><h2>${escapeHtml(offering.heading)}</h2><ul class="plans">${plans}</ul>${notes}<p><a href="${escapeHtml(offering.link.url)}" rel="noopener">${escapeHtml(offering.link.text)}</a></p></section>`;
}

export function renderLandingPage(
  request: Request,
  env: Pick<Bindings, "TERMS_URL" | "PRIVACY_URL" | "GTM_CONTAINER_ID">,
  offering: PlanOffering | null = null,
): Response {
  const language = resolveLandingLanguage(
    request.headers.get("accept-language"),
  );
  const copy = COPY[language];
  const termsUrl = safeExternalUrl(env.TERMS_URL);
  const privacyUrl = safeExternalUrl(env.PRIVACY_URL);

  const footerLinks = [
    `<li><a href="${REPOSITORY_URL}" rel="noopener">GitHub</a></li>`,
    termsUrl
      ? `<li><a href="${escapeHtml(termsUrl)}" rel="noopener">${escapeHtml(copy.terms)}</a></li>`
      : "",
    privacyUrl
      ? `<li><a href="${escapeHtml(privacyUrl)}" rel="noopener">${escapeHtml(copy.privacy)}</a></li>`
      : "",
  ].join("");

  const { board, velocity, agents, cli, closing } = copy;
  const appTabs = board.tabs
    .map(
      (tab, index) =>
        `<span${index === 0 ? ' class="on"' : ""}>${escapeHtml(tab)}</span>`,
    )
    .join("");

  const header = `<header class="top"><a class="brand" href="/">${logoMark("logo")}tatsumaki</a><nav><a href="#board">${escapeHtml(copy.nav.board)}</a><a href="#velocity">${escapeHtml(copy.nav.velocity)}</a><a href="#agents">${escapeHtml(copy.nav.agents)}</a><a class="btn btn-primary btn-sm" href="${SIGN_IN_PATH}">${escapeHtml(copy.signIn)}</a></nav></header>`;

  const hero = `<section class="hero"><span class="eyebrow">${escapeHtml(copy.eyebrow)}</span>${renderHeading("h1", copy.headline)}<p class="lead">${escapeHtml(copy.lead)}</p><div class="actions"><a class="btn btn-primary" href="${SIGN_IN_PATH}">${escapeHtml(copy.signIn)}</a><a class="btn btn-ghost" href="${REPOSITORY_URL}" rel="noopener">${escapeHtml(copy.viewOnGitHub)}</a></div><div class="window" id="board" aria-hidden="true"><div class="titlebar"><i></i><i></i><i></i></div><div class="appnav">${logoMark("logo")}<b>${escapeHtml(board.project)}</b>${appTabs}</div><div class="board">${renderColumn(board.current, board.startLabel, board.currentIterations)}${renderColumn(board.backlog, board.startLabel, board.backlogIterations)}</div></div></section>`;

  const velocitySection = `<section class="section" id="velocity"><div class="text"><span class="kicker">${velocity.kicker}</span>${renderHeading("h2", velocity.heading)}<p>${escapeHtml(velocity.body)}</p>${renderList(velocity.points)}</div><div class="visual" aria-hidden="true"><div class="chart-h"><span>${escapeHtml(velocity.average)}<br><b>15.3 pt</b></span><span>${escapeHtml(velocity.forecast)}<br><b>${escapeHtml(velocity.forecastValue)}</b></span></div><svg class="chart" viewBox="0 0 320 150" width="100%"><g style="fill:var(--primary)"><rect x="16" y="70" width="26" height="60" rx="3" opacity=".55"/><rect x="58" y="52" width="26" height="78" rx="3" opacity=".65"/><rect x="100" y="60" width="26" height="70" rx="3" opacity=".75"/><rect x="142" y="40" width="26" height="90" rx="3" opacity=".85"/><rect x="184" y="46" width="26" height="84" rx="3"/></g><g style="stroke:var(--faint)" fill="none" stroke-dasharray="4 4"><rect x="226" y="48" width="26" height="82" rx="3"/><rect x="268" y="48" width="26" height="82" rx="3"/></g><path style="stroke:var(--orange)" d="M16 44 L310 44" stroke-width="1.5" stroke-dasharray="3 3"/><text x="20" y="145">#1</text><text x="62" y="145">#2</text><text x="104" y="145">#3</text><text x="146" y="145">#4</text><text x="188" y="145">#5</text><text x="228" y="145">${escapeHtml(velocity.forecastBar)}</text><text x="270" y="145">${escapeHtml(velocity.forecastBar)}</text></svg><div class="poker"><div class="pc">1</div><div class="pc">2</div><div class="pc sel">3</div><div class="pc">5</div><div class="pc">8</div></div><p class="caption">${escapeHtml(velocity.poker)}</p></div></section>`;

  const agentsSection = `<section class="section rev" id="agents"><div class="text"><span class="kicker">${agents.kicker}</span>${renderHeading("h2", agents.heading)}<p>${escapeHtml(agents.body)}</p>${renderList(agents.points)}</div><div class="visual chat" aria-hidden="true"><div class="msg me">${escapeHtml(agents.request)}</div><div class="tool">update_story_status · #26 → Finished</div><div class="msg ai">${escapeHtml(agents.answer)}</div></div></section>`;

  const terminalRows = cli.rows
    .map((row) => `<span class="d">${escapeHtml(row)}</span>`)
    .join("\n");
  const cliSection = `<section class="section"><div class="text"><span class="kicker">${cli.kicker}</span>${renderHeading("h2", cli.heading)}<p>${withInlineCode(cli.body)}</p></div><div class="term" aria-hidden="true"><span class="p">$</span> tm story list --iteration current\n${terminalRows}\n<span class="p">$</span> tm story status 23 --status Started\n<span class="d">#23 → Started</span></div></section>`;

  const closingSection = `<section class="closing"><h2>${escapeHtml(closing.heading)}</h2><p>${escapeHtml(closing.body)}</p><div class="actions"><a class="btn btn-light" href="${REPOSITORY_URL}" rel="noopener">${escapeHtml(copy.viewOnGitHub)}</a><a class="btn btn-outline" href="${SIGN_IN_PATH}">${escapeHtml(copy.signIn)}</a></div></section>`;

  const containerId = resolveGtmContainerId(env);
  const scriptUrl = `${new URL(request.url).origin}${ANALYTICS_SCRIPT_PATH}`;
  const analyticsHead = containerId
    ? `${gtmContainerMeta(containerId)}<script src="${ANALYTICS_SCRIPT_PATH}" defer></script>`
    : "";
  const resourcePolicy = containerId
    ? `script-src ${scriptUrl} ${ANALYTICS_CSP_SOURCES.script}; connect-src ${ANALYTICS_CSP_SOURCES.connect}; img-src data: ${ANALYTICS_CSP_SOURCES.img}`
    : "img-src data:";

  const body = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(copy.title)}</title><meta name="description" content="${escapeHtml(copy.description)}"><link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}">${analyticsHead}<style>${STYLE}</style></head><body><div class="wrap">${header}<main>${hero}${velocitySection}${agentsSection}${cliSection}${offering ? renderPricing(offering) : ""}${closingSection}</main><footer><span>© tatsumaki</span><ul>${footerLinks}</ul></footer></div></body></html>`;

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // 同じ `/` がサインイン済みならアプリを返すため、共有キャッシュに載せない。
      "cache-control": "no-store",
      vary: "Accept-Language, Cf-Access-Jwt-Assertion",
      "x-frame-options": "DENY",
      "referrer-policy": containerId
        ? ANALYTICS_REFERRER_POLICY
        : "strict-origin-when-cross-origin",
      "content-security-policy": `default-src 'none'; ${resourcePolicy}; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}
