export type Engine = "chromium" | "firefox" | "webkit";

/** Where the engines differ on purpose. Reasons: ADR-0010, Amendment story #321. */
export const EXPECTED: Record<
  Engine,
  {
    clipboardPermissions: string[];
    /** Chromium throws on construction; the others fire the error event. */
    sandboxedWorkerError: string;
    /** No clipboard permissions policy: a click is enough to write. */
    sandboxCanWriteClipboard: boolean;
    fontRequestMode: "cors" | "no-cors";
    reportsEvalViolation: boolean;
    /** Without site isolation a busy artifact freezes the embedding page. */
    separatesContentProcess: boolean;
  }
> = {
  chromium: {
    clipboardPermissions: ["clipboard-read", "clipboard-write"],
    sandboxedWorkerError: "origin 'null'",
    sandboxCanWriteClipboard: false,
    fontRequestMode: "cors",
    reportsEvalViolation: true,
    separatesContentProcess: true,
  },
  firefox: {
    clipboardPermissions: [],
    sandboxedWorkerError: "worker failed",
    sandboxCanWriteClipboard: true,
    fontRequestMode: "cors",
    reportsEvalViolation: true,
    separatesContentProcess: true,
  },
  webkit: {
    clipboardPermissions: ["clipboard-read"],
    sandboxedWorkerError: "worker failed",
    sandboxCanWriteClipboard: true,
    fontRequestMode: "no-cors",
    reportsEvalViolation: false,
    separatesContentProcess: false,
  },
};
