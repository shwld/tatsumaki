import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PushNotificationSection } from "./push-notification-section";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";
const PUBLIC_KEY = "BAEC";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

function setUp({
  publicKey = PUBLIC_KEY,
  permission = "default" as NotificationPermission,
  answer = "granted" as NotificationPermission,
  subscribed = false,
  supported = true,
} = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${input}`;
      calls.push(key);
      if (key === "GET /api/auth/me/push-subscription") {
        return json({ publicKey: publicKey || null });
      }
      if (key === "POST /api/auth/me/push-subscription/status") {
        return json({ registered: true });
      }
      return new Response(null, { status: 204 });
    }),
  );
  const unsubscribe = vi.fn(async () => true);
  const subscription = {
    endpoint: ENDPOINT,
    options: { applicationServerKey: new Uint8Array([4, 1, 2]).buffer },
    toJSON: () => ({ endpoint: ENDPOINT, keys: {} }),
    unsubscribe,
  };
  let current = subscribed ? subscription : null;
  const pushManager = {
    getSubscription: vi.fn(async () => current),
    subscribe: vi.fn(async () => {
      current = subscription;
      return subscription;
    }),
  };
  const registration = { pushManager };
  const register = vi.fn(async () => registration);
  const requestPermission = vi.fn(async () => answer);
  if (supported) {
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", { permission, requestPermission });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        register,
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
      },
    });
  }
  render(<PushNotificationSection />);
  return { calls, register, requestPermission, unsubscribe, pushManager };
}

const button = (name: string) => screen.findByRole("button", { name });

describe("PushNotificationSection", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("asks for permission on the click and registers the browser", async () => {
    const { calls, register, requestPermission } = setUp();
    const enable = await button("このブラウザに通知する");
    expect(requestPermission).not.toHaveBeenCalled();

    fireEvent.click(enable);

    await button("通知をオフにする");
    expect(register).toHaveBeenCalledWith("/push-sw.js");
    expect(calls).toContain("PUT /api/auth/me/push-subscription");
  });

  it("removes the subscription when turned off", async () => {
    const { calls, unsubscribe } = setUp({
      permission: "granted",
      subscribed: true,
    });

    fireEvent.click(await button("通知をオフにする"));

    await button("このブラウザに通知する");
    expect(calls).toContain("DELETE /api/auth/me/push-subscription");
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("says so when the person refuses the permission", async () => {
    const { calls } = setUp({ answer: "denied" });

    fireEvent.click(await button("このブラウザに通知する"));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "通知が拒否されています",
    );
    expect(calls).not.toContain("PUT /api/auth/me/push-subscription");
  });

  it.each([
    [{ permission: "denied" as const }, "通知が拒否されています"],
    [{ supported: false }, "対応していません"],
    [{ publicKey: "" }, "このサーバーでは"],
  ])("offers no button: %o", async (options, message) => {
    setUp(options);

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(message),
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
