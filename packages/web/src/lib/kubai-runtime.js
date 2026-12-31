/**
 * Kubai's runtime, as every Kubai icon in the app sees it (vite.config.ts aliases
 * `kubai-icons/runtime` here; `kubai-icons-react` imports it). One change: an icon plays no
 * motion of its own and binds no listeners, whatever its `trigger`.
 *
 * Why no motion: Kubai's hover motion is a script tween of a fixed length (about 0.8–2.5s with
 * its settle) that the kit's motion tokens cannot reach, far outside the durations DESIGN.md
 * §Motion allows. An icon takes the ink of its control,
 * so it follows the control's own hover fade on `effects.fast` instead.
 *
 * Why no listeners: the package default, `hover`, binds `focusin` / `focusout` on the svg, and
 * Chromium (so Electron) makes an svg with focus listeners keyboard-focusable. Every icon inside
 * a button became a nameless Tab stop of its own.
 *
 * Fixing both here covers every Kubai call site, in the app and the library halves, with no prop
 * to remember. A controlled `hover` or `active` prop still drives the drawing.
 */
import {
  animate as upstreamAnimate,
  lineIconMarkup as upstreamLineIconMarkup,
  LINE_VARIANTS,
} from "kubai-icons-runtime-upstream";

export * from "kubai-icons-runtime-upstream";

/** Where an icon's motion listens: nowhere. */
export function triggerHost() {
  return null;
}

const lineMarkupCache = new WeakMap();

/** Memoize line-icon SVG markup by `(icon, strokeWidth, variant)` to avoid rebuilding paths on repeated renders. */
export function lineIconMarkup(icon, opts) {
  const sw = opts?.strokeWidth;
  const v = opts?.variant;
  if (sw == null && (v == null || v === "outline")) return icon.markup;
  // The build has neither (scripts/drawn-icons.ts); without a word the icon would be another one there.
  if (v != null && v !== "outline")
    throw new Error(`Kubai "${v}": keep it in drawn-icons.ts first.`);
  if (sw > 2.25)
    throw new Error(`Kubai stroke ${sw}: keep the weight 2.5 in drawn-icons.ts first.`);
  let byOpts = lineMarkupCache.get(icon);
  if (!byOpts) {
    byOpts = new Map();
    lineMarkupCache.set(icon, byOpts);
  }
  const key = `${sw ?? ""}\0${v ?? ""}`;
  let cached = byOpts.get(key);
  if (cached === undefined) {
    cached = upstreamLineIconMarkup(icon, opts);
    byOpts.set(key, cached);
  }
  return cached;
}

/**
 * Lazy animation controller: since `triggerHost()` disables hover listeners globally,
 * almost all icons never animate. Defer upstream `animate()` (DOM queries & motion-controller
 * construction) until a controlled `hover` or `active` state is actually requested.
 */
export function animate(svg, icon, opts) {
  const state = opts?.state;
  const hasInitialState = state != null && Object.keys(state).length > 0;
  if (hasInitialState) {
    return upstreamAnimate(svg, icon, opts);
  }
  if (icon.style === "line") {
    const v = opts?.variant;
    svg.setAttribute("data-variant", LINE_VARIANTS.includes(v) ? v : "outline");
  }
  let real = null;
  let hovered = false;
  let active = false;
  let destroyed = false;
  const ensure = () => {
    if (!real && !destroyed) {
      if (icon.style === "line")
        throw new Error("A Kubai line icon has no motion: keep it in drawn-icons.ts first.");
      real = upstreamAnimate(svg, icon, opts);
    }
    return real;
  };
  return {
    hover(next, instant) {
      const h = !!next;
      if (!real && !h) {
        hovered = false;
        return;
      }
      hovered = h;
      ensure()?.hover(h, instant);
    },
    state(next, instant) {
      if (!real && !next?.active && (!next || Object.keys(next).length === 0)) return;
      if (next && "active" in next) active = !!next.active;
      ensure()?.state(next, instant);
    },
    get hovered() {
      return real ? real.hovered : hovered;
    },
    get active() {
      return real ? real.active : active;
    },
    svg,
    destroy() {
      destroyed = true;
      real?.destroy();
      real = null;
    },
  };
}
