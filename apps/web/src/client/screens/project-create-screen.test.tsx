import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthErrorProvider } from "../contexts/auth-error-context";
import i18n from "i18next";
import { ProjectCreateScreen } from "./project-create-screen";

let offer: { id: string; text: string; url: string } | null = null;
let choices: {
  label: string;
  options: { id: string; label: string }[];
  defaultId: string;
} | null = null;
const offerResponses: number[] = [];
const requestFetch = vi.fn<typeof fetch>();

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={["/projects/new"]}>
      <AuthErrorProvider>
        <Routes>
          <Route path="/projects/new" element={<ProjectCreateScreen />} />
          <Route path="/projects" element={<h1>プロジェクト</h1>} />
        </Routes>
      </AuthErrorProvider>
    </MemoryRouter>,
  );
}

function createDeferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe("ProjectCreateScreen", () => {
  beforeEach(() => {
    offer = null;
    choices = null;
    offerResponses.length = 0;
    requestFetch.mockReset();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        String(input).startsWith("/api/project-creation-requests/offer")
          ? Promise.resolve(
              new Response(JSON.stringify({ offer, choices }), {
                status: offerResponses.shift() ?? 200,
              }),
            )
          : requestFetch(input, init),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const offerLoaded = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

  it("shows the provider's choices as they are and sends the chosen one", async () => {
    choices = {
      label: "Question",
      options: [
        { id: "option-a", label: "Answer A" },
        { id: "option-b", label: "Answer B" },
      ],
      defaultId: "option-a",
    };
    requestFetch.mockImplementation((input) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            String(input) === "/api/projects"
              ? { code: "acquisition_required" }
              : { code: "refused", notice: { text: "Why not", url: "x" } },
          ),
          { status: 409 },
        ),
      ),
    );

    renderScreen();
    await offerLoaded();
    expect(screen.getByRole("radio", { name: "Answer A" })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: "Answer B" }));
    fireEvent.change(screen.getByLabelText("プロジェクト名"), {
      target: { value: "Alpha" },
    });
    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Why not");
    });
    const sent = JSON.parse(String(requestFetch.mock.calls[1]?.[1]?.body));
    expect(sent.choiceId).toBe("option-b");
  });

  it("shows loading state and prevents duplicate submissions while creating", async () => {
    const deferred = createDeferredResponse();
    requestFetch.mockReturnValue(deferred.promise);

    renderScreen();
    await offerLoaded();

    fireEvent.change(screen.getByLabelText("プロジェクト名"), {
      target: { value: "Alpha" },
    });

    const form = screen.getByLabelText("プロジェクト名").closest("form");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);
    fireEvent.submit(form!);

    expect(requestFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "作成中..." })).toBeDisabled();
    expect(screen.getByLabelText("プロジェクト名")).toBeDisabled();

    deferred.resolve(
      new Response(
        JSON.stringify({
          project: {
            id: "01HXYZ",
            name: "Alpha",
          },
        }),
        {
          status: 201,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "プロジェクト" }),
      ).toBeVisible();
    });
  });

  it("restores form controls after a failed request", async () => {
    requestFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: "Server exploded" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );

    renderScreen();
    await offerLoaded();

    fireEvent.change(screen.getByLabelText("プロジェクト名"), {
      target: { value: "Alpha" },
    });
    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Server exploded");
    });

    expect(
      screen.getByRole("button", { name: "プロジェクトを作成" }),
    ).toBeEnabled();
    expect(screen.getByLabelText("プロジェクト名")).toBeEnabled();
  });

  it("shows inline field error for empty project name", async () => {
    renderScreen();
    await offerLoaded();

    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "プロジェクト名は必須です",
    );
    expect(screen.getByLabelText("プロジェクト名")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("プロジェクト名")).toHaveAttribute(
      "aria-describedby",
      "projectName-error",
    );
  });

  it("displays 400 error as field-level error beneath the input", async () => {
    requestFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: "Project name is required" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );

    renderScreen();
    await offerLoaded();

    fireEvent.change(screen.getByLabelText("プロジェクト名"), {
      target: { value: " " },
    });
    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    // Client-side validation catches empty trim
    expect(screen.getByRole("alert")).toHaveTextContent(
      "プロジェクト名は必須です",
    );
  });

  it("displays server 400 field error inline and focuses the field", async () => {
    // Simulate a case where client-side validation passes but server returns 400
    requestFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: "Project name is required" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );

    renderScreen();
    await offerLoaded();

    fireEvent.change(screen.getByLabelText("プロジェクト名"), {
      target: { value: "A" },
    });
    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Project name is required",
      );
    });

    expect(screen.getByLabelText("プロジェクト名")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByLabelText("プロジェクト名"),
      );
    });
  });

  it("preserves input value after validation error and allows resubmission", async () => {
    requestFetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Project name is required" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ project: { id: "01HXYZ", name: "ValidName" } }),
          {
            status: 201,
            headers: { "content-type": "application/json" },
          },
        ),
      );

    renderScreen();
    await offerLoaded();

    fireEvent.change(screen.getByLabelText("プロジェクト名"), {
      target: { value: "ValidName" },
    });
    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Project name is required",
      );
    });

    // Input value is preserved
    expect(screen.getByLabelText("プロジェクト名")).toHaveValue("ValidName");

    // Resubmit
    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "プロジェクト" }),
      ).toBeVisible();
    });
  });

  it("shows error border on the input when field error exists", async () => {
    renderScreen();
    await offerLoaded();

    fireEvent.submit(screen.getByLabelText("プロジェクト名").closest("form")!);

    const input = screen.getByLabelText("プロジェクト名");
    expect(input.className).toContain("border-red-500");
  });

  describe("hosted acquisition", () => {
    const assign = vi.fn();
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });

    beforeEach(() => {
      vi.stubGlobal("location", { ...window.location, assign });
    });

    afterEach(() => {
      assign.mockReset();
    });

    const submitName = (value: string) => {
      fireEvent.change(screen.getByLabelText("プロジェクト名"), {
        target: { value },
      });
      fireEvent.submit(
        screen.getByLabelText("プロジェクト名").closest("form")!,
      );
    };

    it("redirects to the provider when direct creation requires acquisition", async () => {
      requestFetch
        .mockResolvedValueOnce(
          json({ error: "pay first", code: "acquisition_required" }, 409),
        )
        .mockResolvedValueOnce(
          json(
            {
              kind: "redirect",
              projectId: "p1",
              url: "https://provider.example/session",
            },
            201,
          ),
        );

      renderScreen();
      await offerLoaded();
      submitName("Alpha");

      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://provider.example/session"),
      );
      const [, init] = requestFetch.mock.calls[1];
      expect(requestFetch.mock.calls[1][0]).toBe(
        "/api/project-creation-requests",
      );
      expect(JSON.parse(String(init?.body))).toEqual({
        name: "Alpha",
        idempotencyKey: expect.any(String),
      });
    });

    it("reuses the idempotency key for a retry with the same name", async () => {
      requestFetch
        .mockResolvedValueOnce(json({ code: "acquisition_required" }, 409))
        .mockResolvedValueOnce(json({ error: "down" }, 503))
        .mockResolvedValueOnce(json({ code: "acquisition_required" }, 409))
        .mockResolvedValueOnce(json({ error: "down" }, 503));

      renderScreen();
      await offerLoaded();
      submitName("Alpha");
      await screen.findByText("down");
      fireEvent.submit(
        screen.getByLabelText("プロジェクト名").closest("form")!,
      );
      await waitFor(() => expect(requestFetch).toHaveBeenCalledTimes(4));

      const keyOf = (index: number) =>
        JSON.parse(String(requestFetch.mock.calls[index][1]?.body))
          .idempotencyKey;
      expect(keyOf(3)).toBe(keyOf(1));
    });
  });

  describe("provider offer", () => {
    const assign = vi.fn();
    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status });
    const terms = "https://provider.example/terms";

    beforeEach(() => {
      offer = { id: "offer-1", text: "provider offer text", url: terms };
      vi.stubGlobal("location", { ...window.location, assign });
    });

    afterEach(() => {
      assign.mockReset();
    });

    const submit = () => {
      fireEvent.change(screen.getByLabelText("プロジェクト名"), {
        target: { value: "Alpha" },
      });
      fireEvent.submit(
        screen.getByLabelText("プロジェクト名").closest("form")!,
      );
    };

    const sent = () =>
      JSON.parse(String(requestFetch.mock.calls.at(-1)?.[1]?.body));

    it("shows the provider text and sends its id back", async () => {
      requestFetch
        .mockResolvedValueOnce(json({ code: "acquisition_required" }, 409))
        .mockResolvedValueOnce(
          json({ kind: "redirect", url: "https://provider.example/o" }, 201),
        );

      renderScreen();
      expect(
        await screen.findByRole("link", { name: "provider offer text" }),
      ).toHaveAttribute("href", terms);
      submit();

      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://provider.example/o"),
      );
      expect(sent()).toMatchObject({ offerId: "offer-1", locale: "ja" });
    });

    it("stops and shows the new text when the offer is gone", async () => {
      requestFetch
        .mockResolvedValueOnce(json({ code: "acquisition_required" }, 409))
        .mockResolvedValueOnce(
          json(
            {
              code: "offer_unavailable",
              notice: { text: "provider refusal text", url: terms },
            },
            409,
          ),
        );

      renderScreen();
      await screen.findByRole("link", { name: "provider offer text" });
      submit();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "provider refusal text",
      );
      expect(screen.queryByText("provider offer text")).toBeNull();
      expect(assign).not.toHaveBeenCalled();
      expect(requestFetch).toHaveBeenCalledTimes(2);

      fireEvent.change(screen.getByLabelText("プロジェクト名"), {
        target: { value: "" },
      });
      fireEvent.submit(
        screen.getByLabelText("プロジェクト名").closest("form")!,
      );
      expect(screen.getByText("provider refusal text")).toBeVisible();
    });

    it("ignores a late answer for the previous language", async () => {
      let answerJapanese!: (response: Response) => void;
      vi.mocked(fetch).mockImplementation((input) =>
        String(input).endsWith("locale=ja")
          ? new Promise<Response>((resolve) => {
              answerJapanese = resolve;
            })
          : Promise.resolve(
              json({ offer: { id: "en", text: "english", url: terms } }, 200),
            ),
      );

      renderScreen();
      await act(() => i18n.changeLanguage("en"));
      await screen.findByRole("link", { name: "english" });
      answerJapanese(
        json({ offer: { id: "ja", text: "japanese", url: terms } }, 200),
      );
      await offerLoaded();

      expect(screen.queryByText("japanese")).toBeNull();
      await act(() => i18n.changeLanguage("ja"));
    });

    it("does not start an acquisition until the offer can be read", async () => {
      offerResponses.push(503);
      requestFetch.mockResolvedValueOnce(
        json({ code: "acquisition_required" }, 409),
      );

      renderScreen();
      await offerLoaded();
      submit();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "もう一度お試しください",
      );
      await screen.findByRole("link", { name: "provider offer text" });
      expect(requestFetch).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText("プロジェクト名")).toHaveValue("Alpha");
    });
    it("does not wait for the offer to create directly", async () => {
      vi.mocked(fetch).mockImplementation((input, init) =>
        String(input).startsWith("/api/project-creation-requests/offer")
          ? new Promise<Response>(() => {})
          : requestFetch(input, init),
      );
      requestFetch.mockResolvedValueOnce(
        json({ project: { id: "p1", name: "Alpha" } }, 201),
      );

      renderScreen();
      submit();

      expect(
        await screen.findByRole("heading", { name: "プロジェクト" }),
      ).toBeVisible();
    });

    it("creates directly when the offer cannot be read", async () => {
      offerResponses.push(503);
      requestFetch.mockResolvedValueOnce(
        json({ project: { id: "p1", name: "Alpha" } }, 201),
      );

      renderScreen();
      await offerLoaded();
      submit();

      expect(
        await screen.findByRole("heading", { name: "プロジェクト" }),
      ).toBeVisible();
    });
  });
});
