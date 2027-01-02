// Shows Web Push notifications and opens them. It deliberately has no fetch
// handler: nothing is cached and the app does not work offline.

// True only when the app answers that another person is signed in here. With
// no answer (an expired sign-in, offline) the notification is shown as sent.
async function isForSomeoneElse(userId) {
  try {
    const response = await fetch("/api/auth/me/push-subscription/viewer", {
      redirect: "manual",
    });
    if (!response.ok) return false;
    return (await response.json()).userId !== userId;
  } catch {
    return false;
  }
}

async function show(data) {
  if (await isForSomeoneElse(data.userId)) {
    const ja = self.navigator.language.startsWith("ja");
    return self.registration.showNotification(
      ja ? "要判断があります" : "A decision is waiting",
      { tag: data.tag, data: { url: "/" } },
    );
  }
  return self.registration.showNotification(data.title, {
    body: data.body,
    tag: data.tag,
    data: { url: data.url },
  });
}

self.addEventListener("push", (event) => {
  const data = event.data?.json();
  if (data) event.waitUntil(show(data));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    event.notification.data?.url ?? "/",
    self.location.origin,
  );
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const open = windows.find((client) => client.url === url.href);
        return open ? open.focus() : self.clients.openWindow(url.href);
      }),
  );
});
