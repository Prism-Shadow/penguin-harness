/**
 * What takes Escape on the page without being a layer of the kit: a recording over the message box.
 * One press closes exactly one, the topmost. The kit's own dialogs and menus keep their stack
 * (kit-layers.ts); the dialogs of a plugin built against `@prismshadow/penguin-ui` keep that
 * library's, which counts as open here until it leaves the import map.
 */
import { useEffect, useRef } from "react";
import {
  hasEscLayers as hasOlderLayers,
  watchEscLayers as watchOlderLayers,
} from "@prismshadow/penguin-ui";

/** In the order they opened: the last is the topmost. */
const layers: symbol[] = [];
const watchers = new Set<() => void>();

/** Calls `watcher` as a layer opens or closes; returns its unsubscribe. */
export function watchEscLayers(watcher: () => void): () => void {
  watchers.add(watcher);
  const stop = watchOlderLayers(watcher);
  return () => {
    watchers.delete(watcher);
    stop();
  };
}

/** Registers a layer as it opens; pair with {@link popEscLayer}. */
export function pushEscLayer(): symbol {
  const id = Symbol("esc-layer");
  layers.push(id);
  for (const watcher of watchers) watcher();
  return id;
}

/** Takes a layer out; one already gone is a no-op. */
export function popEscLayer(id: symbol): void {
  const i = layers.lastIndexOf(id);
  if (i === -1) return;
  layers.splice(i, 1);
  for (const watcher of watchers) watcher();
}

/** Whether a layer is open: an app-wide shortcut must not run behind it. */
export function hasEscLayers(): boolean {
  return layers.length > 0 || hasOlderLayers();
}

/**
 * Joins the Escape stack while `active`: an Escape press calls `onEscape` only while this layer
 * is the topmost one.
 *
 * `onEscape` is read through a ref so the effect re-runs ONLY when `active` flips: call sites pass
 * an inline arrow, and re-running on its identity would pop and re-push the layer on every render
 * — jumping it back above a menu or dialog opened inside it, so Escape would close the outer layer
 * instead of the inner one.
 */
export function useEscLayer(active: boolean, onEscape: () => void): void {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    const id = pushEscLayer();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && layers.at(-1) === id) onEscapeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      popEscLayer(id);
    };
  }, [active]);
}
