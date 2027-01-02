import type { ReactNode } from "react";
import { createPortal } from "react-dom";

let inlinePortals = false;

/**
 * Switches portals to inline rendering for Node-only static-markup tests, where
 * `react-dom/server` refuses `createPortal`.
 */
export function setInlinePortalsForTest(enabled: boolean): void {
  inlinePortals = enabled;
}

/** Renders `node` into `container` via `createPortal`, or inline when test mode is enabled. */
export function renderPortal(node: ReactNode, container: Element | DocumentFragment): ReactNode {
  return inlinePortals ? node : createPortal(node, container);
}
