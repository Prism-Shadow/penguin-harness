/**
 * The bottom-right corner column: the long operations' progress cards, with the download window
 * under them (components/downloads/) while it is shown, kept off the chat composer
 * (lib/corner-clearance.ts). Portaled over the page on the toast layer, so it takes no room from
 * the page, the sidebar or a conversation's docks; mounted once at the app's root, outside every
 * page, so navigating never takes it away.
 *
 * The kit's Toaster stacks from the same corner. The two share it rather than overlap: the toasts
 * stand above the column's cards and windows, and above the composer whenever the column is lifted
 * clear of it, so a toast never covers the window's rows or the send button.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { ProgressToasts } from "@prismshadow/penguin-ui";
import { DownloadsPanel, useDownloadsPanelShown } from "../components/downloads/downloads-panel";
import { followCornerPlace, type CornerPlace } from "../lib/corner-clearance";

/** The space between the column and the toasts above it. */
const GAP_REM = 0.5;
const TOAST_VIEWPORT = '[data-slot="toast-viewport"]';

/**
 * Keeps the column and the toasts above it at their place. Written straight to the elements, as it
 * changes in every frame while the composer or a panel beside it takes another size; an inline
 * `bottom` wins over the 1rem of the toasts' own classes. Returns how to look for toasts that were
 * mounted since, and how to end it.
 */
function keepCorner(column: HTMLElement | null) {
  let place: CornerPlace | null = null;
  let height = 0;
  const viewports = new Set<HTMLElement>();
  const write = (viewport: HTMLElement) => {
    const base = place === null ? "1rem" : `${place.bottom}px`;
    const above = height > 0 ? `calc(${base} + ${height}px + ${GAP_REM}rem)` : base;
    const own = height === 0 && place === null;
    viewport.style.bottom = own || !viewport.dataset.position?.startsWith("bottom") ? "" : above;
  };
  const apply = () => {
    for (const viewport of viewports) {
      if (viewport.isConnected) write(viewport);
      else viewports.delete(viewport);
    }
    if (column === null) return;
    column.style.bottom = place === null ? "" : `${place.bottom}px`;
    column.style.maxHeight = place === null ? "" : `${place.maxHeight}px`;
  };

  const turned = new MutationObserver((records) => {
    for (const { target } of records) write(target as HTMLElement);
  });
  const find = (root: ParentNode): boolean => {
    const found = [...root.querySelectorAll<HTMLElement>(TOAST_VIEWPORT)];
    if (root instanceof HTMLElement && root.matches(TOAST_VIEWPORT)) found.push(root);
    for (const viewport of found) {
      if (viewports.has(viewport)) continue;
      viewports.add(viewport);
      turned.observe(viewport, { attributes: true, attributeFilter: ["data-position"] });
      write(viewport);
    }
    return found.length > 0;
  };
  // Toasts mount in a portal of their own, whose content may follow just after it.
  const arrived = new MutationObserver((records) => {
    for (const { addedNodes } of records)
      for (const node of addedNodes)
        if (node instanceof HTMLElement && !find(node)) queueMicrotask(() => find(node));
  });
  arrived.observe(document.body, { childList: true });

  // The cards and the rows of the download window come and go.
  const measure = () => {
    height = column?.getBoundingClientRect().height ?? 0;
    apply();
  };
  const rows = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
  if (column !== null) rows?.observe(column);
  measure();
  const leave = followCornerPlace((next) => {
    place = next;
    apply();
  });
  find(document);
  return {
    find,
    end: () => {
      leave();
      rows?.disconnect();
      arrived.disconnect();
      turned.disconnect();
      for (const viewport of viewports) viewport.style.bottom = "";
    },
  };
}

export function CornerStack() {
  const downloads = useDownloadsPanelShown();
  const corner = useRef<ReturnType<typeof keepCorner> | null>(null);
  useLayoutEffect(() => {
    const kept = keepCorner(document.querySelector<HTMLElement>("[data-corner-column]"));
    corner.current = kept;
    return kept.end;
  }, []);
  // Sibling <Toaster /> mounts after <CornerStack /> on initial render; look once after commit.
  useEffect(() => {
    corner.current?.find(document);
  }, []);
  // On the kit: its styles hold inside this class (kit-beside/scope.ts).
  const window = (
    <div className="style-penguin contents">
      <DownloadsPanel />
    </div>
  );
  return <ProgressToasts after={downloads ? window : null} />;
}
