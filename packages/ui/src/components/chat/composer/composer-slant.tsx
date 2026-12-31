/**
 * Whether the composer's font draws italic text at its upright widths, so the Markdown highlight
 * may slant emphasis without moving a glyph off the textarea's.
 *
 * A family with no italic face of its own is slanted by the browser, which keeps every advance
 * width: the bundled faces (Mona Sans, IBM Plex Sans, Shantell Sans, the CJK faces) are such
 * families. A family that ships a true italic, as the system faces a Primer page falls back on
 * often do, draws narrower or wider italic glyphs, and slanting it would misplace the caret. So
 * the answer is measured, not assumed: a probe holding Latin letters, digits and punctuation, in the
 * text body's own font, upright and then italic. Greek and Cyrillic are left out on purpose: the
 * bundled faces lack them, so they fall back to a system face, which on Linux often ships a true
 * italic and would keep every theme upright. The cost is that emphasised Greek or Cyrillic text in
 * such a fallback can sit a hair off the caret. It is measured again when the page's fonts finish
 * loading, when the sample's own width changes (a face swapped in), and whenever <html> changes
 * its attributes (the theme, the mode, the font pairing and the text size all live there).
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

const SAMPLE = "The quick brown fox jumps over 13 lazy dogs, “quoted” & (bracketed)!";

/**
 * The probe to render beside the text body, and whether italic fits. The probe takes the text
 * body's type through the classes it is given and is never drawn.
 */
export function useSlantFits(textClass: string): { probe: ReactNode; fits: boolean } {
  const ref = useRef<HTMLSpanElement>(null);
  const fits = useMeasuredFit(ref);
  // Clipped to the text body, so the sample's width never widens what scrolls around it.
  const probe = (
    <span aria-hidden className="pointer-events-none invisible absolute inset-0 overflow-hidden">
      <span ref={ref} className={`${textClass} absolute top-0 left-0 whitespace-pre`}>
        {SAMPLE}
      </span>
    </span>
  );
  return { probe, fits };
}

function useMeasuredFit(ref: RefObject<HTMLSpanElement | null>): boolean {
  const [fits, setFits] = useState(false);
  useEffect(() => {
    const probe = ref.current;
    if (probe === null) return;
    const measure = () => {
      probe.style.fontStyle = "normal";
      const upright = probe.getBoundingClientRect().width;
      probe.style.fontStyle = "italic";
      const slanted = probe.getBoundingClientRect().width;
      setFits(upright > 0 && Math.abs(upright - slanted) < 0.01);
    };
    measure();
    const fonts = typeof document.fonts === "undefined" ? undefined : document.fonts;
    fonts?.addEventListener("loadingdone", measure);
    const observer = new MutationObserver(measure);
    observer.observe(document.documentElement, { attributes: true });
    // A face that finishes loading changes the sample's width. WebKit can swap a face in without a
    // `loadingdone` the probe hears, which left the first, fallback-font answer standing.
    const resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    resized?.observe(probe);
    return () => {
      fonts?.removeEventListener("loadingdone", measure);
      observer.disconnect();
      resized?.disconnect();
    };
  }, [ref]);
  return fits;
}
