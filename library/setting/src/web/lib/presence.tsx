/** A part of a page that comes and goes in place, opening on its height; it leaves with what it last showed. */
import { useRef, type ReactNode } from "react";
import { usePresence } from "@prismshadow/penguin-kit";

export function Presence({ show, children }: { show: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(children);
  if (show) last.current = children;
  const mounted = usePresence(box, show, { height: true });
  return mounted ? <div ref={box}>{last.current}</div> : null;
}
