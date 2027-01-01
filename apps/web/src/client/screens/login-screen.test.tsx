import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EmailCodeSignIn } from "../components/email-code-sign-in";
import { LoginScreen } from "./login-screen";
import { SingleUseInvitationAcceptScreen } from "./single-use-invitation-accept-screen";

describe("LoginScreen", () => {
  it("renders the app title", () => {
    render(<LoginScreen />);
    expect(
      screen.getByRole("heading", { name: "tatsumaki" }),
    ).toBeInTheDocument();
  });

  it("renders a login link", () => {
    render(<LoginScreen />);
    const link = screen.getByRole("link", { name: "ログイン" });
    expect(link).toHaveAttribute("href", "/cdn-cgi/access/login");
  });

  it("applies the stored theme outside the app layout", () => {
    localStorage.setItem("tatsumaki:theme-mode", "dark");
    render(<LoginScreen />);
    expect(document.documentElement.dataset.theme).toBe("dark");
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.documentElement.classList.remove("dark");
  });

  it("shows sign-in prompt", () => {
    render(<LoginScreen />);
    expect(screen.getByText(/サインイン/)).toBeInTheDocument();
  });

  it("shows password reset guidance for Cloudflare Access", () => {
    render(<LoginScreen />);
    expect(
      screen.getByRole("heading", { name: "パスワードを忘れた場合" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "パスワードリセットを開始する" }),
    ).toHaveAttribute("href", "/cdn-cgi/access/login");
  });

  it("hides the Access links when the server does not offer Access", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ methods: [] }));
    render(<LoginScreen />);
    await waitFor(() => expect(screen.queryByRole("link")).toBeNull());
    expect(fetchSpy).toHaveBeenCalledWith("/api/identity/methods");
    fetchSpy.mockRestore();
  });

  it.each([
    [["google"], ["Google でログイン"]],
    [
      ["access", "google"],
      ["Google でログイン", "ログイン", "パスワードリセットを開始する"],
    ],
  ])("shows the links for %s", async (methods, names) => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ methods }));
    render(<LoginScreen />);
    await waitFor(() =>
      expect(
        screen.getAllByRole("link").map((link) => link.textContent),
      ).toEqual(names),
    );
    fetchSpy.mockRestore();
  });

  it("passes the return path to Google and explains a failure", async () => {
    window.history.replaceState(
      null,
      "",
      "/login?returnTo=%2Foauth%2Fauthorize%3Fstate%3D1&error=signup_not_allowed",
    );
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ methods: ["google"] }));
    render(<LoginScreen />);

    const link = await screen.findByRole("link", { name: "Google でログイン" });
    expect(link).toHaveAttribute(
      "href",
      "/api/identity/google?returnTo=%2Foauth%2Fauthorize%3Fstate%3D1",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "このアカウントでは登録できません",
    );
    fetchSpy.mockRestore();
    window.history.replaceState(null, "", "/");
  });

  it("keeps a single-use invitation across sign-in without sending it", async () => {
    window.history.replaceState(
      null,
      "",
      "/login?returnTo=%2Finvite#invite-value",
    );
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) =>
        input === "/api/identity/methods"
          ? Response.json({ methods: ["google"] })
          : Response.json({ projectId: "p1" }),
      );
    const login = render(<LoginScreen />);
    const link = await screen.findByRole("link", { name: "Google でログイン" });
    expect(link).toHaveAttribute(
      "href",
      "/api/identity/google?returnTo=%2Finvite",
    );
    expect(window.location.hash).toBe("");
    login.unmount();

    // Google から戻ると fragment のない /invite が開く。
    window.history.replaceState(null, "", "/invite");
    render(<SingleUseInvitationAcceptScreen />);
    await screen.findByText(/招待を承認しました/);
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/invitation-links/accept",
      expect.objectContaining({
        body: JSON.stringify({ token: "invite-value" }),
      }),
    );
    expect(sessionStorage.length).toBe(0);
    fetchSpy.mockRestore();
    window.history.replaceState(null, "", "/");
  });

  it("sends a code and signs in with it", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(
        Response.json({ error: "invalid_code" }, { status: 400 }),
      )
      .mockResolvedValueOnce(Response.json({ redirectTo: "/projects" }));
    const onSignedIn = vi.fn();
    render(<EmailCodeSignIn returnTo="/projects" onSignedIn={onSignedIn} />);

    fireEvent.change(screen.getByLabelText("メールアドレス"), {
      target: { value: "person@allowed.example" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "ログインコードを送る" }),
    );
    const code = await screen.findByLabelText("ログインコード(6 桁)");
    fireEvent.change(code, { target: { value: "123456" } });
    const submit = screen.getByRole("button", { name: "コードでログイン" });
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "コードが違います。",
    );
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith("/projects"));
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "/api/identity/email-code/verify",
      expect.objectContaining({
        body: JSON.stringify({
          email: "person@allowed.example",
          code: "123456",
          returnTo: "/projects",
        }),
      }),
    );
    fetchSpy.mockRestore();
  });

  it("shows the email form when the server offers codes", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ methods: ["email_code"] }));
    render(<LoginScreen />);
    expect(
      await screen.findByRole("button", { name: "ログインコードを送る" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    fetchSpy.mockRestore();
  });
});
