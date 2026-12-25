/**
 * The drawer at the page's right edge. The page beside it stays in use, so the next choice is one
 * click away: it takes the keyboard when it opens, and gives it back when it closes.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { S } from "../../lib/strings";
import { MapIcon } from "./map-icon";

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
  const end = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setBelow(!entry!.isIntersecting && entry!.boundingClientRect.top > 0),
      // The last lines may stand under the fade before it goes.
      { root: drawer.current, rootMargin: "0px 0px 32px" },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, []);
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
      <div ref={end} />
      {/* The keyboard scrolls the drawer by itself, and a screen reader reads on. */}
      <div className="map-below" hidden={!below} aria-hidden="true">
        <button
          type="button"
          tabIndex={-1}
          onClick={() =>
            drawer.current!.scrollBy({
              top: drawer.current!.clientHeight * 0.7,
              behavior: "smooth",
            })
          }
        >
          <MapIcon name="chevronDown" />
        </button>
      </div>
    </aside>
  );
}
