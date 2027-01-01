import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

const EDGE = 8;
const WIDTH = 288;

/**
 * Shows `text` below its child while it is hovered or focused. Drawn on the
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
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const show = (element: Element) => {
    const box = element.getBoundingClientRect();
    setAt({
      top: box.bottom + 4,
      left: Math.max(
        EDGE,
        Math.min(box.left, window.innerWidth - WIDTH - EDGE),
      ),
    });
  };
  const hide = () => setAt(null);

  useEffect(() => {
    if (!at) return;
    const close = (event: Event) => {
      if (event.type === "keydown" && (event as KeyboardEvent).key !== "Escape")
        return;
      setAt(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", close);
    };
  }, [at]);

  return (
    <span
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
              className="pointer-events-none fixed z-50 w-max rounded-md bg-gray-900 px-2 py-1 text-xs break-all text-white shadow-md"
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
