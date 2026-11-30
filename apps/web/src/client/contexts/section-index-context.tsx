import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router";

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
  useRestoreFragment(titles);
  return { titles, register };
}

// セクションは読み込み後に描画されるため、URL を開いた時点のブラウザの移動は届かない。
function useRestoreFragment(titles: ReadonlyMap<string, string>) {
  const anchorId = useLocation().hash.slice(1);
  const pending = useRef(anchorId);
  useEffect(() => {
    // 描画を待つ間に利用者が別の場所へ移動したら、後から引き戻さない。
    if (anchorId !== pending.current) pending.current = "";
    if (!titles.has(pending.current)) return;
    const section = document.getElementById(pending.current);
    pending.current = "";
    section?.focus({ preventScroll: true });
    section?.scrollIntoView();
  }, [anchorId, titles]);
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
