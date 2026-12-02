import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthErrorProvider } from "../contexts/auth-error-context";
import { GiftScreen } from "./gift-screen";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return <span data-testid="location">{pathname + search + hash}</span>;
}

const renderScreen = (path = "/gift#gift-secret") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthErrorProvider>
        <Routes>
          <Route path="/gift" element={<GiftScreen />} />
          <Route path="/projects/new/complete" element={<h1>completing</h1>} />
        </Routes>
        <LocationProbe />
      </AuthErrorProvider>
    </MemoryRouter>,
  );

const submit = (name = "Alpha") => {
  fireEvent.change(screen.getByLabelText("プロジェクト名"), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole("button", { name: "無料で作成" }));
};

describe("GiftScreen", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("removes the secret from the URL and waits for an explicit submit", () => {
    renderScreen();

    expect(screen.getByTestId("location").textContent).toBe("/gift");
    expect(screen.getByRole("button", { name: "無料で作成" })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the secret in the body and moves to the completion screen", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ projectId: "p1" }, 201));
    renderScreen();
    submit();

    expect(await screen.findByText("completing")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      "/api/project-creation-requests/invitation",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "Alpha", token: "gift-secret" }),
      }),
    );
    expect(screen.getByTestId("location").textContent).toBe(
      "/projects/new/complete?request=p1&from=gift",
    );
  });

  it("asks to open the link again when the secret is missing", () => {
    renderScreen("/gift");

    expect(screen.getByRole("status").textContent).toContain(
      "招待リンクをもう一度開いてください",
    );
    expect(screen.queryByRole("button", { name: "無料で作成" })).toBeNull();
  });

  it("keeps the input and secret for a retry after a temporary failure", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ error: "down" }, 503))
      .mockResolvedValueOnce(json({ projectId: "p1" }, 201));
    renderScreen();
    submit();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "現在は作成できません",
    );
    fireEvent.click(screen.getByRole("button", { name: "無料で作成" }));

    expect(await screen.findByText("completing")).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls[1]).toEqual(
      vi.mocked(fetch).mock.calls[0],
    );
  });

  it("reports an unavailable invitation", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      json({ code: "invitation_unavailable" }, 409),
    );
    renderScreen();
    submit();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "この招待は利用できません",
    );
    expect(screen.queryByRole("button", { name: "無料で作成" })).toBeNull();
  });

  it("requires a project name", async () => {
    renderScreen();
    submit("  ");

    expect(await screen.findByText("プロジェクト名は必須です")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});
