/**
 * A change of the theme, or between light and dark, played as one cross-fade of the whole window.
 *
 * Either one recolours every surface at once. Some of them carry their own colour transitions and
 * most do not, so on its own the switch half-fades and half-cuts, and every frame of it styles
 * half the page again. Here it runs inside a root view transition of type `penguin-theme`: the old
 * window is photographed and fades out over the new one on the effects spring (the UI package's
 * theme.css, effects.fast under reduced motion, where a fade still plays). For the frame the new
 * colours land in, the root carries `data-theme-switching`, which zeroes every transition's
 * duration, so no element fades its own colour under the cross-fade. A transition already running
 * toward a value the switch does not change (a segmented thumb on its way to the item just chosen)
 * keeps running.
 *
 * Without view transitions the switch applies at once. The caller asks only when there is
 * something to change.
 */
export const THEME_TRANSITION_TYPE = "penguin-theme";
const SWITCHING_ATTR = "data-theme-switching";

/** Changes so far: the root is let go by the newest one only. */
let latest = 0;

export function crossFadeTheme(doc: Document, apply: () => void): void {
  const root = doc.documentElement;
  if (
    typeof doc.startViewTransition !== "function" ||
    doc.visibilityState !== "visible" ||
    typeof CSS === "undefined" ||
    !CSS.supports(`selector(:active-view-transition-type(${THEME_TRANSITION_TYPE}))`)
  ) {
    apply();
    return;
  }
  const turn = ++latest;
  const transition = doc.startViewTransition({
    update: () => {
      root.setAttribute(SWITCHING_ATTR, "");
      apply();
    },
    types: [THEME_TRANSITION_TYPE],
  });
  // The new state is photographed, with its colours computed under the zeroed durations, before
  // `ready` settles: from then on dropping the attribute changes no value and starts nothing. It
  // does have every element styled again, so it waits for the frame after the change's own. A
  // skipped transition rejects `ready` and may do so before its update has run: wait for both.
  void Promise.allSettled([transition.updateCallbackDone, transition.ready]).then(() =>
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (turn === latest) root.removeAttribute(SWITCHING_ATTR);
      }),
    ),
  );
}
