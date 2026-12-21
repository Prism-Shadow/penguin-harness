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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { DownloadsPanel, useDownloadsPanelShown } from "../components/downloads/downloads-panel";
import { useCornerPlace } from "../lib/corner-clearance";

/** The space between the download window and the toasts above it. */
const GAP_REM = 0.5;
const TOAST_VIEWPORT_SELECTOR = '[data-slot="toast-viewport"]';
const TOAST_BOTTOM_SELECTOR = '[data-slot="toast-viewport"][data-position^="bottom"]';

function syncToastViewport(el: HTMLElement, value: string | null): void {
  if (value !== null && el.matches(TOAST_BOTTOM_SELECTOR)) {
    el.style.bottom = value;
  } else {
    el.style.removeProperty("bottom");
  }
}

function applyToastBottom(
  root: ParentNode,
  value: string | null,
  watchViewport?: (el: HTMLElement) => void,
): void {
  const viewports = root.querySelectorAll<HTMLElement>(TOAST_VIEWPORT_SELECTOR);
  for (const el of viewports) {
    syncToastViewport(el, value);
    watchViewport?.(el);
  }
}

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
  // The toast viewport's own classes stand it 1rem off the bottom; setting inline `bottom`
  // directly on the viewport element wins over them while the corner holds something the toasts
  // must clear, without mounting or mutating a `<style>` tag (which triggers a full Blink
  // `StyleEngine::UpdateActiveStyle` pass on every composer clearance change / session switch).
  const toastBottom = shown
    ? `calc(${base} + ${height}px + ${GAP_REM}rem)`
    : place === null
      ? null
      : base;
  const toastBottomRef = useRef<string | null>(toastBottom);
  toastBottomRef.current = toastBottom;
  const watchViewportRef = useRef<((el: HTMLElement) => void) | undefined>(undefined);
  useLayoutEffect(() => {
    if (toastBottom === null || typeof MutationObserver === "undefined" || !document.body) {
      watchViewportRef.current = undefined;
      applyToastBottom(document, toastBottom);
      return;
    }
    const watched = new WeakSet<HTMLElement>();
    const posObserver = new MutationObserver((records) => {
      const value = toastBottomRef.current;
      for (const rec of records) {
        if (rec.target instanceof HTMLElement) {
          syncToastViewport(rec.target, value);
        }
      }
    });
    const watchViewport = (el: HTMLElement) => {
      if (watched.has(el)) return;
      watched.add(el);
      posObserver.observe(el, { attributes: true, attributeFilter: ["data-position"] });
    };
    watchViewportRef.current = watchViewport;
    applyToastBottom(document, toastBottom, watchViewport);

    let pendingCheck = false;
    const observer = new MutationObserver((records) => {
      const value = toastBottomRef.current;
      if (value === null) return;
      let needsMicrotask = false;
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(TOAST_VIEWPORT_SELECTOR)) {
            syncToastViewport(node, value);
            watchViewport(node);
          } else {
            const matched = node.querySelectorAll<HTMLElement>(TOAST_VIEWPORT_SELECTOR);
            if (matched.length > 0) {
              for (const el of matched) {
                syncToastViewport(el, value);
                watchViewport(el);
              }
            } else {
              needsMicrotask = true;
            }
          }
        }
      }
      if (needsMicrotask && !pendingCheck) {
        pendingCheck = true;
        queueMicrotask(() => {
          pendingCheck = false;
          if (toastBottomRef.current !== null) {
            applyToastBottom(document, toastBottomRef.current, watchViewport);
          }
        });
      }
    });
    observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect();
      posObserver.disconnect();
      watchViewportRef.current = undefined;
    };
  }, [toastBottom]);
  // Sibling <KitToaster /> mounts after <CornerStack /> on initial render; sync once after commit.
  useEffect(() => {
    applyToastBottom(document, toastBottomRef.current, watchViewportRef.current);
  }, []);
  useLayoutEffect(() => () => applyToastBottom(document, null), []);
  return (
    <>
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
