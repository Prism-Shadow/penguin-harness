/**
 * The drawer at the page's right edge. The page beside it stays in use, so the next choice is one
 * click away: it takes the keyboard when it opens, and gives it back when it closes.
 */
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { S } from "../../lib/strings";

export function Drawer({
  escape,
  onClose,
  children,
}: {
  /** Whether Escape closes it: not while something lies over it. */
  escape: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const self = drawer.current!;
    self.focus({ preventScroll: true });
    return () => {
      const held =
        document.activeElement === document.body || self.contains(document.activeElement);
      if (held && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!escape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [escape, onClose]);
  return (
    <aside ref={drawer} className="map-panel" tabIndex={-1} aria-label={S.map.panel.label}>
      {children}
    </aside>
  );
}
