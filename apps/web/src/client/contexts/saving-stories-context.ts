import { createContext, useContext } from "react";

export const SavingStoriesContext = createContext<ReadonlySet<string>>(
  new Set(),
);

export function useIsStorySaving(storyId: string): boolean {
  return useContext(SavingStoriesContext).has(storyId);
}
