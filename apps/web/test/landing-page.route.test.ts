import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveLandingLanguage } from "../src/presentation/landing-page";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";

const SPA_INDEX = '<!doctype html><div id="root"></div>';

const mutableEnv = env as unknown as {
  ASSETS?: Fetcher;
  TERMS_URL?: string;
  PRIVACY_URL?: string;
};

describe("landing page at /", () => {
  const originalAssets = mutableEnv.ASSETS;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    mutableEnv.ASSETS = {
      fetch: async () =>
        new Response(SPA_INDEX, {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    } as unknown as Fetcher;
  });

  afterEach(() => {
    mutableEnv.ASSETS = originalAssets;
    delete mutableEnv.TERMS_URL;
    delete mutableEnv.PRIVACY_URL;
  });

  it("shows the public landing page to signed-out visitors", async () => {
    const response = await SELF.fetch("https://localhost/", {
      redirect: "manual",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    const html = await response.text();
    expect(html).toContain('<html lang="ja">');
    // 「見通し」のあとは常に改行し、読点は付けない。
    expect(html).toContain(
      "<h1>未来を見通し<br><em>プロジェクトをそだてる。</em></h1>",
    );
    expect(html).toContain('href="/projects"');
    // ロゴ (#548 の案 A「スタック」) は SVG で埋め込む。
    expect(html).toContain(
      '<rect x="2" y="3.5" width="20" height="4.5" rx="2.25"/>',
    );
    expect(html).not.toContain(SPA_INDEX);
    // Access の背後にあるアセットや外部リソースは読まない。
    expect(html).not.toMatch(/<(script|img)\b/);
    expect(html.match(/<link\b[^>]*>/g)).toEqual([
      expect.stringContaining('rel="icon" type="image/svg+xml" href="data:'),
    ]);
    expect(response.headers.get("content-security-policy")).toContain(
      "img-src data:",
    );
    expect(html).not.toContain("/assets/");
    // デスクトップアプリはまだ紹介しない。
    expect(html).not.toContain("デスクトップ");
  });

  it("serves the app to signed-in users as before", async () => {
    const response = await SELF.fetch("https://localhost/", {
      headers: await createAuthHeaders(),
      redirect: "manual",
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(SPA_INDEX);
  });

  it("shows the landing page when the Access token is invalid", async () => {
    const response = await SELF.fetch("https://localhost/", {
      headers: await createAuthHeaders({ aud: ["other-audience"] }),
      redirect: "manual",
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("プロジェクトをそだてる。");
  });

  it("keeps redirecting other signed-out paths to /login", async () => {
    const response = await SELF.fetch("https://localhost/projects", {
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/login");
  });

  it("follows Accept-Language for English visitors", async () => {
    const response = await SELF.fetch("https://localhost/", {
      headers: { "accept-language": "en-US,en;q=0.9,ja;q=0.5" },
    });

    const html = await response.text();
    expect(html).toContain('<html lang="en">');
    expect(html.toLowerCase()).not.toContain("desktop");
    expect(html).toContain(">Sign in<");
    expect(html).toContain("See further.<br><em>Grow your project.</em>");
  });

  it("links terms and privacy only when https URLs are configured", async () => {
    mutableEnv.TERMS_URL = "https://example.com/terms";
    mutableEnv.PRIVACY_URL = "javascript:alert(1)";

    const html = await (await SELF.fetch("https://localhost/")).text();

    expect(html).toContain('href="https://example.com/terms"');
    expect(html).not.toContain("javascript:");
  });
});

describe("resolveLandingLanguage", () => {
  it.each([
    [null, "ja"],
    ["", "ja"],
    ["ja-JP,ja;q=0.9,en;q=0.8", "ja"],
    ["en-US,en;q=0.9", "en"],
    ["en;q=0.4,ja;q=0.6", "ja"],
    ["fr-FR,fr;q=0.9", "ja"],
    ["fr,en;q=0.5", "en"],
  ] as const)("%s -> %s", (header, expected) => {
    expect(resolveLandingLanguage(header)).toBe(expected);
  });
});
