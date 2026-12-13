import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

import {
  analyticsRoutePattern,
  externalReferrerOrigin,
} from "../lib/analytics";

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
  }
}

function startGtm(containerId: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(containerId)}`;
  document.head.appendChild(script);
}

export function AnalyticsPageViews() {
  const { pathname } = useLocation();
  const lastPathname = useRef<string | null>(null);

  useEffect(() => {
    const containerId = document.querySelector<HTMLMetaElement>(
      'meta[name="gtm-container-id"]',
    )?.content;
    if (!containerId || lastPathname.current === pathname) return;

    const pattern = analyticsRoutePattern(pathname);
    if (!pattern) return;

    const isFirstView = lastPathname.current === null;
    lastPathname.current = pathname;
    const page = {
      page_location: `${window.location.origin}${pattern}`,
      page_title: pattern,
      page_referrer: isFirstView
        ? externalReferrerOrigin(document.referrer, window.location.origin)
        : "",
    };
    const dataLayer = (window.dataLayer ??= []);
    if (isFirstView) {
      dataLayer.push(
        { "gtm.start": Date.now(), event: "gtm.js" },
        { event: "tatsumaki_init", ...page },
      );
    }
    dataLayer.push({ event: "tatsumaki_page_view", ...page });
    if (isFirstView) startGtm(containerId);
  }, [pathname]);

  return null;
}
