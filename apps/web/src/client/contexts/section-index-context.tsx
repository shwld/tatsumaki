import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
} from "react";

type RegisterSection = (anchorId: string, title: string) => () => void;

export const SectionIndexContext = createContext<RegisterSection | null>(null);

// 表示条件は各セクションが持つため、索引は描画されたセクションの届け出から作る。
export function useSectionIndex() {
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const register = useCallback<RegisterSection>((anchorId, title) => {
    setTitles((previous) => new Map(previous).set(anchorId, title));
    return () =>
      setTitles((previous) => {
        const next = new Map(previous);
        next.delete(anchorId);
        return next;
      });
  }, []);
  return { titles, register };
}

export function useSectionIndexEntry(
  anchorId: string | undefined,
  title: string,
) {
  const register = useContext(SectionIndexContext);
  useLayoutEffect(
    () => (anchorId ? register?.(anchorId, title) : undefined),
    [register, anchorId, title],
  );
}
