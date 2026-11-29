export type ContentWidth = "readable" | "full";

export const CONTENT_WIDTH_CLASS: Record<ContentWidth, string> = {
  readable: "mx-auto w-full max-w-3xl",
  full: "",
};
