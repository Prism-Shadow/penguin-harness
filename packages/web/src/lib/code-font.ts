/**
 * Fetches the font of code once the app's first picture stands and the page has nothing to do. The
 * browser fetches a font only when a text wants it, so without this the first conversation with
 * code stands in one of the system's fonts for a frame or two, and its lines change their height
 * as the font arrives.
 */
import { useEffect } from "react";

function fetchCodeFont(): void {
  const names = getComputedStyle(document.documentElement).getPropertyValue("--ui-font-mono");
  // The first one draws the code. The others would be fetched as well, the one for Chinese too.
  const first = names.split(",")[0]?.trim();
  // A font that can't be had is no fault here: the text says so by its looks, as without this.
  if (first) document.fonts?.load(`1em ${first}`).catch(() => undefined);
}

export function useCodeFontEarly(): void {
  useEffect(() => {
    if (typeof requestIdleCallback !== "function") {
      const later = setTimeout(fetchCodeFont, 1000);
      return () => clearTimeout(later);
    }
    const idle = requestIdleCallback(fetchCodeFont);
    return () => cancelIdleCallback(idle);
  }, []);
}
