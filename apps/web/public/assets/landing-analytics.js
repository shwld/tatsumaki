(() => {
  const meta = document.querySelector('meta[name="gtm-container-id"]');
  if (!meta) return;

  const query = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(location.search)) {
    if (key.startsWith("utm_")) query.append(key, value);
  }
  const search = query.toString();

  let referrer = "";
  try {
    const origin = new URL(document.referrer).origin;
    if (origin !== location.origin) referrer = origin;
  } catch {}

  const page = {
    page_location: `${location.origin}/${search ? `?${search}` : ""}`,
    page_title: "/",
    page_referrer: referrer,
  };
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(
    { "gtm.start": Date.now(), event: "gtm.js" },
    { event: "tatsumaki_init", ...page },
    { event: "tatsumaki_page_view", ...page },
  );

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(meta.content)}`;
  document.head.append(script);
})();
