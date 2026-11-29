import { useEffect, useState } from "react";

type Breakpoint = "sm" | "md" | "lg";

function getBreakpoint(desktopMinWidth: number): Breakpoint {
  if (typeof window === "undefined") return "lg";
  const width = window.innerWidth;
  if (width >= desktopMinWidth) return "lg";
  if (width >= 768) return "md";
  return "sm";
}

export function useBreakpoint(desktopMinWidth = 1024): Breakpoint {
  const [breakpoint, setBreakpoint] = useState<Breakpoint>(() =>
    getBreakpoint(desktopMinWidth),
  );

  useEffect(() => {
    const handleResize = () => {
      setBreakpoint(getBreakpoint(desktopMinWidth));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [desktopMinWidth]);

  return breakpoint;
}
