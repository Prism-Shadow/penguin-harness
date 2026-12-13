/**
 * Kubai's runtime, as every Kubai icon in the app sees it (vite.config.ts aliases
 * `kubai-icons/runtime` here; `kubai-icons-react` imports it). One change: an icon whose trigger
 * is the package default, `hover`, plays its motion from the closest interactive element (the
 * `auto` rule) and never binds listeners on its own `<svg>`.
 *
 * Why: `hover` binds `focusin` / `focusout` on the svg, and Chromium (so Electron) makes an svg
 * with focus listeners keyboard-focusable. Every icon inside a button became a nameless Tab stop
 * of its own (p4-r1-a11y-001). Fixing it here covers every Kubai call site, in the app and the
 * library halves, with no prop to remember. An icon outside any control stays still.
 */
import { triggerHost as upstreamTriggerHost } from "kubai-icons-runtime-upstream";

export * from "kubai-icons-runtime-upstream";

/** Where an icon's motion listens: never the svg itself. */
export function triggerHost(svg, icon, trigger = "hover") {
  return upstreamTriggerHost(svg, icon, trigger === "hover" ? "auto" : trigger);
}
