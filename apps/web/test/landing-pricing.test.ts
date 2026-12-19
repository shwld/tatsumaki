import { describe, expect, it, vi } from "vitest";
import type { Bindings } from "../src/index";
import { serveLandingPage } from "../src/presentation/serve-landing-page";

const OFFERING = {
  heading: "Pricing <b>",
  plans: [{ label: "Plan A", price: "10 per month" }],
  notes: ["A note"],
  link: { text: "Details", url: "https://provider.example/terms" },
};

const serve = async (getPlanOffering?: () => Promise<unknown>) => {
  const env = (getPlanOffering
    ? {
        ENTITLEMENT_MODE: "control-plane",
        CONTROL_PLANE: { getPlanOffering },
      }
    : {}) as unknown as Bindings;
  const response = await serveLandingPage(
    new Request("https://tatsumaki.example/", {
      headers: { "accept-language": "en" },
    }),
    env,
  );
  return { status: response.status, html: await response.text() };
};

describe("pricing on the landing page", () => {
  it("shows the provider's offering in the page language", async () => {
    const getPlanOffering = vi.fn(async () => ({ offering: OFFERING }));

    const { html } = await serve(getPlanOffering);

    expect(getPlanOffering).toHaveBeenCalledWith({ locale: "en" });
    expect(html).toContain("<h2>Pricing &lt;b&gt;</h2>");
    expect(html).toContain("<b>10 per month</b>");
    expect(html).toContain('href="https://provider.example/terms"');
  });

  it("has no pricing without a provider", async () => {
    expect((await serve()).html).not.toContain('id="pricing"');
  });

  it("still shows the page when the provider fails", async () => {
    const { status, html } = await serve(() =>
      Promise.reject(new Error("unavailable")),
    );

    expect(status).toBe(200);
    expect(html).not.toContain('id="pricing"');
  });
});
