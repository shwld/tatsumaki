const CONTAINER_ID_PATTERN = /^GTM-[A-Z0-9]+$/;

export function resolveGtmContainerId(env: {
  GTM_CONTAINER_ID?: string;
}): string | null {
  const id = env.GTM_CONTAINER_ID?.trim();
  return id && CONTAINER_ID_PATTERN.test(id) ? id : null;
}

export function gtmContainerMeta(containerId: string): string {
  return `<meta name="gtm-container-id" content="${containerId}">`;
}

/**
 * GTM と GA4(Google シグナル・広告機能なし)が使う接続先。
 * https://developers.google.com/tag-platform/security/guides/csp
 *
 * `'unsafe-inline'` と `'unsafe-eval'` は足さないので、コンテナ側の
 * カスタム HTML タグとカスタム JavaScript 変数は動かない。
 */
export const ANALYTICS_CSP_SOURCES = {
  script: "https://www.googletagmanager.com",
  img: "https://www.googletagmanager.com https://*.google-analytics.com",
  connect:
    "https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com",
};

/**
 * 同一 origin の遷移でも `document.referrer` に project ID などのパスが
 * 残らないようにする。
 */
export const ANALYTICS_REFERRER_POLICY = "strict-origin";
