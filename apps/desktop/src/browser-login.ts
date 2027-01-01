import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Google は埋め込みの画面でのログインを拒否するので、ブラウザで行う(ADR-0023 §9)。
const LOGIN_TIMEOUT_MS = 5 * 60_000;

const secret = () => randomBytes(32).toString("base64url");

/** 画面の遷移がアプリ本体の Google ログインなら、戻り先を返す。 */
export function googleSignInReturnTo(
  url: string,
  allowedOrigin: string,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.origin !== allowedOrigin ||
    parsed.pathname !== "/api/identity/google"
  ) {
    return null;
  }
  const returnTo = parsed.searchParams.get("returnTo");
  if (!returnTo?.startsWith("/")) return "/";
  const target = new URL(returnTo, allowedOrigin);
  return target.origin === allowedOrigin ? target.toString() : "/";
}

export type BrowserLogin = {
  /** システムのブラウザで開く URL。 */
  startUrl: string;
  /** 承認されたら交換に使う値。拒否、時間切れ、中止では null。 */
  result: Promise<{ code: string; verifier: string } | null>;
  cancel: () => void;
};

export async function startBrowserLogin(
  origin: string,
  timeoutMs = LOGIN_TIMEOUT_MS,
): Promise<BrowserLogin> {
  const verifier = secret();
  const state = secret();
  let finish: (code: string | null) => void = () => {};
  const code = new Promise<string | null>((resolve) => {
    finish = resolve;
  });

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    // state が違う要求は、このログインの結果ではないので待ち続ける。
    if (
      url.pathname !== "/callback" ||
      url.searchParams.get("state") !== state
    ) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      connection: "close",
    });
    response.end(
      '<!doctype html><meta charset="utf-8"><title>tatsumaki</title><p>このタブを閉じて、デスクトップアプリに戻ってください。</p>',
    );
    finish(url.searchParams.get("code"));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const timer = setTimeout(() => finish(null), timeoutMs);
  const result = code.then((value) => {
    clearTimeout(timer);
    server.close();
    return value ? { code: value, verifier } : null;
  });

  const startUrl = new URL("/api/identity/desktop/start", origin);
  startUrl.search = new URLSearchParams({
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    state,
    port: String((server.address() as AddressInfo).port),
  }).toString();

  return {
    startUrl: startUrl.toString(),
    result,
    cancel: () => finish(null),
  };
}

/**
 * 画面の中で実行し、その画面にセッション cookie を受け取る。実行は読み込みの
 * 完了まで待たされるので、画面の origin は実行する時にも確かめ、送り先は固定する。
 */
export function exchangeScript(
  origin: string,
  value: { code: string; verifier: string },
): string {
  const url = new URL("/api/identity/desktop/exchange", origin).toString();
  return `location.origin === ${JSON.stringify(new URL(origin).origin)} &&
fetch(${JSON.stringify(url)}, {
  method: "POST",
  redirect: "error",
  headers: { "content-type": "application/json" },
  body: ${JSON.stringify(JSON.stringify(value))},
}).then((response) => response.ok)`;
}

/**
 * 承認されたログインを画面に反映する。交換の応答を待つ間に接続先が変わったら、
 * 画面を移動せず、失敗も知らせない。
 */
export async function finishBrowserLogin({
  isCurrent,
  exchange,
  open,
}: {
  isCurrent: () => boolean;
  exchange: () => Promise<boolean>;
  open: () => Promise<void>;
}): Promise<void> {
  if (!isCurrent()) return;
  let accepted: boolean;
  try {
    accepted = await exchange();
  } catch (error) {
    if (!isCurrent()) return;
    throw error;
  }
  if (!isCurrent()) return;
  if (!accepted) throw new Error("The sign-in code was rejected");
  await open();
}
