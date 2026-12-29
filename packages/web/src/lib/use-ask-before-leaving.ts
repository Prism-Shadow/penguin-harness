/**
 * Asks before the page goes — a reload, a closed tab, a closed desktop window or a quit — for as
 * long as `active` is true. The browser asks in its own words, the desktop shell in its box
 * (packages/desktop/src/unload-prompt.ts). For a loss that is no form's: a form's unsaved edits go
 * through the unsaved-changes registry, which asks on a route change too.
 */
import { useEffect } from "react";

export function useAskBeforeLeaving(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const ask = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      // The legacy half of the same request, which some browsers still read.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [active]);
}
