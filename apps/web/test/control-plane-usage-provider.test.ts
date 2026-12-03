import { afterEach, describe, expect, it, vi } from "vitest";
import { ControlPlaneUsageProvider } from "../src/infrastructure/entitlements/control-plane-usage-provider";

describe("ControlPlaneUsageProvider failure log", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const lookUp = (getProjectUsage: () => Promise<unknown>) =>
    new ControlPlaneUsageProvider({ getProjectUsage }).getProjectUsage("p1");

  it("records a known runtime error and rethrows it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("Network connection lost.");

    await expect(lookUp(() => Promise.reject(error))).rejects.toBe(error);

    expect(log).toHaveBeenCalledExactlyOnceWith({
      event: "project_usage.lookup_failed",
      errorType: "Error",
      runtimeError: "Network connection lost",
    });
  });

  it("does not log the message of any other error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      lookUp(() => Promise.reject(new TypeError("someone@example.com"))),
    ).rejects.toThrow();

    expect(log).toHaveBeenCalledExactlyOnceWith({
      event: "project_usage.lookup_failed",
      errorType: "TypeError",
      runtimeError: null,
    });
  });
});
