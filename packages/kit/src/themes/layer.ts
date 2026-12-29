/**
 * The layer scale for code that sets a z-index itself (`style={{ zIndex: layer("dock") }}`). The
 * numbers live in layers.css alone, whose header says what each layer is for; a class names one through
 * its `z-<layer>` utility.
 */
export type Layer =
  | "behind"
  | "sticky"
  | "sticky-head"
  | "raised"
  | "handle"
  | "window-overlay"
  | "dock"
  | "dock-handle"
  | "menu"
  | "modal"
  | "popover"
  | "toast"
  | "window-controls"
  | "tooltip"
  | "drag-preview";

/** The layer's z-index as a CSS value, `var(--layer-<name>)`. */
export function layer(name: Layer): string {
  return `var(--layer-${name})`;
}
