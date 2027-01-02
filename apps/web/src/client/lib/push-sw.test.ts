// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import source from "../../../public/push-sw.js?raw";

const data = {
  title: "#1 Story",
  body: "Which one?",
  url: "/projects/p/stories/1",
  tag: "decision:p:1",
  userId: "owner",
};

async function push(fetch: () => Promise<Response>) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn();
  const self = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener;
    },
    navigator: { language: "ja-JP" },
    registration: { showNotification },
  };
  new Function("self", "fetch", source)(self, fetch);
  let shown: Promise<unknown> | undefined;
  listeners.push!({
    data: { json: () => data },
    waitUntil: (work: Promise<unknown>) => {
      shown = work;
    },
  });
  await shown;
  return showNotification.mock.calls;
}

const full = [
  [data.title, { body: data.body, tag: data.tag, data: { url: data.url } }],
];

describe("push-sw.js", () => {
  it("shows the story and the question to their recipient", async () => {
    const calls = await push(async () => Response.json({ userId: "owner" }));

    expect(calls).toEqual(full);
  });

  it("hides them when another person is signed in", async () => {
    const calls = await push(async () => Response.json({ userId: "other" }));

    expect(calls).toEqual([
      ["要判断があります", { tag: data.tag, data: { url: "/" } }],
    ]);
  });

  it("shows them when who is signed in cannot be told", async () => {
    const expired = await push(async () => new Response(null, { status: 401 }));
    const offline = await push(async () => {
      throw new TypeError("offline");
    });

    expect(expired).toEqual(full);
    expect(offline).toEqual(full);
  });
});
