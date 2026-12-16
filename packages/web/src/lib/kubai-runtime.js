/**
 * Kubai's runtime, as every Kubai icon in the app sees it (vite.config.ts aliases
 * `kubai-icons/runtime` here; `kubai-icons-react` imports it). One change: an icon plays no
 * motion of its own and binds no listeners, whatever its `trigger`.
 *
 * Why no motion: Kubai's hover motion is a script tween of a fixed length (about 0.8–2.5s with
 * its settle) that the kit's motion tokens cannot reach, far outside the durations DESIGN.md
 * §Motion allows (lead decision ML6 of the motion audit). An icon takes the ink of its control,
 * so it follows the control's own hover fade on `effects.fast` instead.
 *
 * Why no listeners: the package default, `hover`, binds `focusin` / `focusout` on the svg, and
 * Chromium (so Electron) makes an svg with focus listeners keyboard-focusable. Every icon inside
 * a button became a nameless Tab stop of its own (p4-r1-a11y-001).
 *
 * Fixing both here covers every Kubai call site, in the app and the library halves, with no prop
 * to remember. A controlled `hover` or `active` prop still drives the drawing.
 */
export * from "kubai-icons-runtime-upstream";

/** Where an icon's motion listens: nowhere. */
export function triggerHost() {
  return null;
}
