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
import { ProjectCreateScreen } from "./project-create-screen";

let trialDays: number | null = null;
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
    trialDays = null;
    offerResponses.length = 0;
    requestFetch.mockReset();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        String(input) === "/api/project-creation-requests/offer"
          ? Promise.resolve(
              new Response(JSON.stringify({ trialDays }), {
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

  describe("free trial", () => {
    const assign = vi.fn();
    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status });

    beforeEach(() => {
      trialDays = 30;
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

    const sentOffer = () =>
      JSON.parse(String(requestFetch.mock.calls.at(-1)?.[1]?.body)).offer;

    it("says the project is free for 30 days before it is created", async () => {
      requestFetch
        .mockResolvedValueOnce(json({ code: "acquisition_required" }, 409))
        .mockResolvedValueOnce(
          json({ kind: "redirect", url: "https://provider.example/t" }, 201),
        );

      renderScreen();
      await screen.findByRole("button", { name: "30日間無料で始める" });
      expect(screen.getByText(/30日間無料で試せます/)).toBeVisible();
      submit();

      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://provider.example/t"),
      );
      expect(sentOffer()).toBe("trial");
    });

    it("does not move to a charge without telling when the trial is refused", async () => {
      requestFetch
        .mockResolvedValueOnce(json({ code: "acquisition_required" }, 409))
        .mockResolvedValueOnce(json({ code: "trial_unavailable" }, 409));

      renderScreen();
      await screen.findByRole("button", { name: "30日間無料で始める" });
      submit();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "無料期間は利用できませんでした",
      );
      expect(screen.queryByText(/30日間無料で試せます/)).toBeNull();
      expect(
        screen.getByRole("button", { name: "プロジェクトを作成" }),
      ).toBeEnabled();
      expect(assign).not.toHaveBeenCalled();
      expect(requestFetch).toHaveBeenCalledTimes(2);

      fireEvent.change(screen.getByLabelText("プロジェクト名"), {
        target: { value: "" },
      });
      fireEvent.submit(
        screen.getByLabelText("プロジェクト名").closest("form")!,
      );
      expect(screen.getByText(/申込と同時に課金が始まります/)).toBeVisible();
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
      await screen.findByRole("button", { name: "30日間無料で始める" });
      expect(requestFetch).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText("プロジェクト名")).toHaveValue("Alpha");
    });

    it("does not wait for the offer to create directly", async () => {
      vi.mocked(fetch).mockImplementation((input, init) =>
        String(input) === "/api/project-creation-requests/offer"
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
