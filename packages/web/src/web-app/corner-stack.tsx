/**
 * The bottom-right corner column: the download window (components/downloads/) while it is shown,
 * kept off the chat composer (lib/corner-clearance.ts). Portaled over the page, so it takes no
 * room from the page, the sidebar or a conversation's docks; mounted once at the app's root,
 * outside every page, so navigating never takes it away.
 *
 * The kit's Toaster stacks from the same corner (long operations' progress included, through
 * `startProgress`). The two share it rather than overlap: the toasts stand above the download
 * window while it is shown, and above the composer whenever the column is lifted clear of it, so a
 * toast never covers the window's rows or the send button.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { DownloadsPanel, useDownloadsPanelShown } from "../components/downloads/downloads-panel";
import { useCornerPlace } from "../lib/corner-clearance";

/** The space between the download window and the toasts above it. */
const GAP_REM = 0.5;

/** The download window's height while it is on screen, followed as its rows come and go. */
function useHeight(ref: RefObject<HTMLElement | null>, active: boolean): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!active || element === null) {
      setHeight(0);
      return;
    }
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, active]);
  return height;
}

export function CornerStack() {
  const place = useCornerPlace();
  const shown = useDownloadsPanelShown();
  const columnRef = useRef<HTMLDivElement>(null);
  const height = useHeight(columnRef, shown);
  const base = place === null ? "1rem" : `${place.bottom}px`;
  // The toast viewport's own classes stand it 1rem off the bottom; this unlayered rule wins over
  // them only while the corner holds something the toasts must clear.
  const toastBottom = shown
    ? `calc(${base} + ${height}px + ${GAP_REM}rem)`
    : place === null
      ? null
      : base;
  return (
    <>
      {toastBottom !== null && (
        <style>{`[data-slot="toast-viewport"][data-position^="bottom"]{bottom:${toastBottom}}`}</style>
      )}
      {shown &&
        createPortal(
          <div
            ref={columnRef}
            data-corner-column=""
            // kit-native: floats over the page like the kit's FloatingPanel (z-50), under the Toaster (z-60)
            className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end sm:left-auto"
            style={
              place === null ? undefined : { bottom: place.bottom, maxHeight: place.maxHeight }
            }
          >
            <DownloadsPanel />
          </div>,
          document.body,
        )}
    </>
  );
}
