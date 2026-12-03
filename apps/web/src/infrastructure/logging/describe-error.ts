// message は個人情報や秘密を含みうるためログに出さず、一致した定型句だけを出す。
const RUNTIME_ERRORS = [
  "Cannot perform I/O on behalf of a different request",
  "Network connection lost",
  "The script will never generate a response",
  "Too many subrequests",
] as const;

export const describeError = (error: unknown) => {
  if (!(error instanceof Error)) {
    return { errorType: "unknown", runtimeError: null };
  }
  return {
    errorType: error.constructor.name,
    runtimeError:
      RUNTIME_ERRORS.find((known) => error.message.startsWith(known)) ?? null,
  };
};
