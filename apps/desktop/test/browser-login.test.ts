import { createHash } from "node:crypto";
import { describe, expect, it } from "bun:test";
import {
  exchangeScript,
  finishBrowserLogin,
  googleSignInReturnTo,
  startBrowserLogin,
} from "../src/browser-login";

const ORIGIN = "https://tatsumaki.example";

describe("googleSignInReturnTo", () => {
  it("handles only the Google sign-in of the viewer origin", () => {
    expect(googleSignInReturnTo(`${ORIGIN}/api/identity/google`, ORIGIN)).toBe(
      "/",
    );
    expect(
      googleSignInReturnTo(
        `${ORIGIN}/api/identity/google?returnTo=%2Fprojects%2F1`,
        ORIGIN,
      ),
    ).toBe(`${ORIGIN}/projects/1`);
    expect(googleSignInReturnTo(`${ORIGIN}/login`, ORIGIN)).toBeNull();
    expect(
      googleSignInReturnTo("https://other.example/api/identity/google", ORIGIN),
    ).toBeNull();
  });

  it("does not return to another origin", () => {
    expect(
      googleSignInReturnTo(
        `${ORIGIN}/api/identity/google?returnTo=%2F%2Fevil.example`,
        ORIGIN,
      ),
    ).toBe("/");
  });
});

describe("startBrowserLogin", () => {
  const callbackUrl = (startUrl: string, query: Record<string, string>) => {
    const port = new URL(startUrl).searchParams.get("port");
    return `http://127.0.0.1:${port}/callback?${new URLSearchParams(query)}`;
  };

  it("returns the code with the verifier behind the challenge", async () => {
    const login = await startBrowserLogin(ORIGIN);
    const start = new URL(login.startUrl);
    expect(start.origin).toBe(ORIGIN);
    expect(start.pathname).toBe("/api/identity/desktop/start");

    const state = start.searchParams.get("state") ?? "";
    await fetch(callbackUrl(login.startUrl, { state, code: "the-code" }));
    const result = await login.result;

    expect(result?.code).toBe("the-code");
    expect(
      createHash("sha256")
        .update(result?.verifier ?? "")
        .digest("base64url"),
    ).toBe(start.searchParams.get("challenge") ?? "");
  });

  it("ignores a callback with another state", async () => {
    const login = await startBrowserLogin(ORIGIN);
    const state = new URL(login.startUrl).searchParams.get("state") ?? "";

    const other = await fetch(
      callbackUrl(login.startUrl, { state: "other", code: "injected" }),
    );
    expect(other.status).toBe(404);
    await fetch(callbackUrl(login.startUrl, { state, code: "real" }));

    expect((await login.result)?.code).toBe("real");
  });

  it("gives up when denied, cancelled or timed out", async () => {
    const denied = await startBrowserLogin(ORIGIN);
    const state = new URL(denied.startUrl).searchParams.get("state") ?? "";
    await fetch(
      callbackUrl(denied.startUrl, { state, error: "access_denied" }),
    );
    expect(await denied.result).toBeNull();

    const cancelled = await startBrowserLogin(ORIGIN);
    cancelled.cancel();
    expect(await cancelled.result).toBeNull();

    const slow = await startBrowserLogin(ORIGIN, 1);
    expect(await slow.result).toBeNull();
  });
});

describe("exchangeScript", () => {
  const run = async (pageOrigin: string, code: string) => {
    const sent: { url: string; init: RequestInit }[] = [];
    const script = exchangeScript(ORIGIN, { code, verifier: "v" });
    const ok = await new Function("location", "fetch", `return ${script}`)(
      { origin: pageOrigin },
      async (url: string, init: RequestInit) => {
        sent.push({ url, init });
        return { ok: true };
      },
    );
    return { ok, sent };
  };

  it("sends the values as data to the fixed origin", async () => {
    const { ok, sent } = await run(ORIGIN, '"); alert(1); ("');

    expect(ok).toBe(true);
    expect(sent[0]?.url).toBe(`${ORIGIN}/api/identity/desktop/exchange`);
    expect(sent[0]?.init.redirect).toBe("error");
    expect(JSON.parse(String(sent[0]?.init.body))).toEqual({
      code: '"); alert(1); ("',
      verifier: "v",
    });
  });

  it("sends nothing when the page became another origin", async () => {
    const { ok, sent } = await run("https://other.example", "code");

    expect(ok).toBe(false);
    expect(sent).toEqual([]);
  });
});

describe("finishBrowserLogin", () => {
  /** 交換の応答を保留し、その間に接続先を変えられるようにする。 */
  const start = () => {
    const state = { current: true, opened: false };
    let respond: (accepted: boolean) => void = () => {};
    let fail: (error: Error) => void = () => {};
    const done = finishBrowserLogin({
      isCurrent: () => state.current,
      exchange: () =>
        new Promise<boolean>((resolve, reject) => {
          respond = resolve;
          fail = reject;
        }),
      open: async () => {
        state.opened = true;
      },
    });
    return {
      state,
      done,
      respond: (accepted: boolean) => respond(accepted),
      fail: () => fail(new Error("navigated")),
    };
  };

  it("opens the return page after an accepted exchange", async () => {
    const login = start();
    login.respond(true);
    await login.done;

    expect(login.state.opened).toBe(true);
  });

  it("reports a rejected code", async () => {
    const login = start();
    login.respond(false);

    await expect(login.done).rejects.toThrow("rejected");
    expect(login.state.opened).toBe(false);
  });

  it("stays put when the viewer URL changed during the exchange", async () => {
    for (const outcome of ["accepted", "rejected", "failed"]) {
      const login = start();
      login.state.current = false;
      if (outcome === "failed") login.fail();
      else login.respond(outcome === "accepted");
      await login.done;

      expect(login.state.opened).toBe(false);
    }
  });
});
