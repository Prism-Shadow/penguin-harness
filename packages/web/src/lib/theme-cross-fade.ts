/**
 * A change between light and dark, played as one cross-fade of the whole window.
 *
 * Toggling `html.dark` recolours every surface at once. Some of them carry their own colour
 * transitions and most do not, so on its own the switch half-fades and half-cuts. Here it runs
 * inside a root view transition of type `penguin-theme`: the old window is photographed and fades
 * out over the new one on the effects spring (the UI package's theme.css, effects.fast under
 * reduced motion, where a fade still plays). For the frame the new colours land in, the root
 * carries `data-theme-switching`, which zeroes every transition's duration, so no element fades
 * its own colour under the cross-fade. A transition already running toward a value the switch
 * does not change (a segmented thumb on its way to the item just chosen) keeps running.
 *
 * Without view transitions, or with nothing to change, the switch applies at once.
 */
export const THEME_TRANSITION_TYPE = "penguin-theme";
const SWITCHING_ATTR = "data-theme-switching";

export function crossFadeTheme(doc: Document, dark: boolean, apply: () => void): void {
  const root = doc.documentElement;
  if (
    root.classList.contains("dark") === dark ||
    typeof doc.startViewTransition !== "function" ||
    doc.visibilityState !== "visible" ||
    typeof CSS === "undefined" ||
    !CSS.supports(`selector(:active-view-transition-type(${THEME_TRANSITION_TYPE}))`)
  ) {
    apply();
    return;
  }
  const transition = doc.startViewTransition({
    update: () => {
      root.setAttribute(SWITCHING_ATTR, "");
      apply();
    },
    types: [THEME_TRANSITION_TYPE],
  });
  // The new state is photographed, with its colours computed under the zeroed durations, before
  // `ready` settles: from then on dropping the attribute changes no value and starts nothing. A
  // skipped transition rejects `ready` and may do so before its update has run: wait for both.
  void Promise.allSettled([transition.updateCallbackDone, transition.ready]).then(() =>
    root.removeAttribute(SWITCHING_ATTR),
  );
}
