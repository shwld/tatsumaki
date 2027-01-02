import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

const EDGE = 8;
const WIDTH = 288;

/**
 * Shows `text` by its child while it is hovered or focused: below it, or above
 * it when the child is in the lower half of the window. Drawn on the
 * body, so that neither scrolling lists nor later sticky rows can cover it.
 * The child names itself for screen readers; this is for the eye only.
 */
export function FocusHint({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  const [at, setAt] = useState<CSSProperties | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const show = useCallback((element: Element) => {
    const box = element.getBoundingClientRect();
    const below = window.innerHeight - box.bottom;
    const side =
      below >= box.top
        ? { top: box.bottom + 4, maxHeight: below - 4 - EDGE }
        : {
            bottom: window.innerHeight - box.top + 4,
            maxHeight: box.top - 4 - EDGE,
          };
    setAt({
      ...side,
      left: Math.max(
        EDGE,
        Math.min(box.left, window.innerWidth - WIDTH - EDGE),
      ),
    });
  }, []);
  const hide = () => setAt(null);

  const open = at !== null;

  useEffect(() => {
    if (!open) return;
    // Moving focus to a child out of view scrolls to it: follow, do not close.
    const onScroll = () => {
      const element = anchor.current;
      if (element?.contains(document.activeElement)) show(element);
      else setAt(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAt(null);
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, show]);

  return (
    <span
      ref={anchor}
      className="inline-flex"
      onPointerEnter={(event) => show(event.currentTarget)}
      onPointerLeave={hide}
      onFocus={(event) => show(event.currentTarget)}
      onBlur={hide}
      onClick={hide}
    >
      {children}
      {at
        ? createPortal(
            <span
              aria-hidden="true"
              className="pointer-events-none fixed z-50 w-max overflow-hidden rounded-md bg-gray-900 px-2 py-1 text-xs break-all text-white shadow-md"
              style={{ ...at, maxWidth: WIDTH }}
            >
              {text}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
