import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { LoginScreen } from "./login-screen";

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
});
