import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { hasNativeResizeObserver } from "@prismshadow/penguin-web/internal";

/*
 * The App Center tile name's line breaks: a port of the UI package's `PhraseText`
 * (packages/ui/src/components/shell/launch-grid/phrase-breaks.tsx), which the kit has no part for.
 * It only adds break opportunities (`<wbr>`) to the text; the tile's own span carries the look.
 */

/**
 * Where a tile's name may break across its two lines. `word-break: keep-all` (the tile's name)
 * breaks Chinese only at spaces and punctuation, which is right while every phrase of the name
 * (its text between two spaces) fits on a line: a name of two phrases around a spaced dot breaks
 * after the dot. A phrase too long for a line would otherwise break at whichever character the
 * line runs out on, often one character before the end of a word, which is left alone on the
 * second line. Such a phrase, and only such a phrase, may break between two of its words.
 *
 * The words come from the platform's word segmenter (`Intl.Segmenter`, a dictionary), with two
 * corrections for the short names tiles carry. Characters it hands back one by one are most often
 * one word it does not know, so consecutive ones stay together. A single character still standing
 * alone binds to a neighbour: at the end of the run to the word before it, as a suffix does,
 * anywhere else to the word after it, as a prefix does. Without a segmenter the name stays whole
 * and `keep-all` alone decides.
 */
const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("zh", { granularity: "word" })
    : null;

const HAN = /\p{Script=Han}/u;
const ALL_HAN = /^\p{Script=Han}+$/u;
const SPACE = /^\s+$/;
const chars = (text: string) => Array.from(text).length;

/** One run's dictionary words grouped into the units a line may break between. */
function runUnits(words: readonly string[]): string[] {
  const grouped: { text: string; loose: boolean }[] = [];
  for (const word of words) {
    const last = grouped.at(-1);
    const loose = chars(word) === 1;
    if (loose && last?.loose) last.text += word;
    else grouped.push({ text: word, loose });
  }
  const units: string[] = [];
  let prefix = "";
  grouped.forEach(({ text }, i) => {
    const alone = chars(text) === 1;
    if (alone && i === grouped.length - 1 && units.length > 0) {
      units.push(`${units.pop()}${text}`);
    } else if (alone && i < grouped.length - 1) {
      prefix += text;
    } else {
      units.push(prefix + text);
      prefix = "";
    }
  });
  return units;
}

/**
 * A phrase cut into the pieces a line may break between: inside a run of Chinese characters,
 * between its words. Everything else stays inside its piece. The pieces join back into the phrase.
 */
export function phrasePieces(text: string): string[] {
  if (segmenter === null || !HAN.test(text)) return [text];
  const pieces: string[] = [];
  let current = "";
  let run: string[] = [];
  const flush = () => {
    runUnits(run).forEach((unit, i) => {
      if (i > 0) {
        pieces.push(current);
        current = "";
      }
      current += unit;
    });
    run = [];
  };
  for (const { segment } of segmenter.segment(text)) {
    if (ALL_HAN.test(segment)) {
      run.push(segment);
      continue;
    }
    flush();
    current += segment;
  }
  flush();
  pieces.push(current);
  return pieces;
}

const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) return sharedMeasureCtx;
  try {
    const canvas = document.createElement("canvas");
    sharedMeasureCtx = canvas.getContext("2d");
  } catch {
    sharedMeasureCtx = null;
  }
  return sharedMeasureCtx;
}

// One shared ResizeObserver and one shared document.fonts listener for all PhraseText tiles,
// so opening or revealing the App Center does not allocate 20+ observers and listeners.
let sharedPhraseRO: ResizeObserver | null = null;
let sharedPhraseROImpl: typeof ResizeObserver | null = null;
const phraseCallbacks = new Map<Element, Set<(entryWidth?: number) => void>>();
const fontCallbacks = new Set<() => void>();
let fontListenerAttached = false;
let fontStyleEpoch = 0;
const cachedFontStyles = new Map<string, { font: string; ls: number; padX: number }>();

function fontStyleKey(line: Element): string {
  const cls = typeof line.className === "string" ? line.className : "";
  if (typeof document === "undefined") return `${fontStyleEpoch}|${cls}`;
  const d = document.documentElement.dataset;
  return `${fontStyleEpoch}|${d.theme ?? ""}|${d.textSize ?? ""}|${d.fontLatin ?? ""}|${d.fontCjk ?? ""}|${d.fontMono ?? ""}|${cls}`;
}

function onSharedFontsDone() {
  fontStyleEpoch += 1;
  cachedFontStyles.clear();
  for (const fn of fontCallbacks) fn();
}

function getSharedPhraseRO(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null;
  if (sharedPhraseROImpl !== ResizeObserver) {
    sharedPhraseRO?.disconnect();
    sharedPhraseROImpl = ResizeObserver;
    sharedPhraseRO = new ResizeObserver((entries) => {
      // Committed before the frame is painted, so no name is seen breaking twice.
      flushSync(() => {
        for (const entry of entries) {
          const listeners = phraseCallbacks.get(entry.target);
          if (!listeners) continue;
          for (const fn of listeners) fn(entry.contentRect.width);
        }
      });
    });
  }
  return sharedPhraseRO;
}

function observePhraseLine(line: Element, fn: (entryWidth?: number) => void): () => void {
  const ro = getSharedPhraseRO();
  if (!ro) return () => {};
  let set = phraseCallbacks.get(line);
  if (!set) {
    set = new Set();
    phraseCallbacks.set(line, set);
    ro.observe(line);
  }
  set.add(fn);
  return () => {
    const current = phraseCallbacks.get(line);
    if (!current) return;
    current.delete(fn);
    if (current.size === 0) {
      phraseCallbacks.delete(line);
      ro.unobserve(line);
    }
  };
}

function subscribePhraseFont(fn: () => void): () => void {
  const fonts = typeof document === "undefined" ? undefined : document.fonts;
  if (!fonts?.addEventListener) return () => {};
  if (!fontListenerAttached) {
    fontListenerAttached = true;
    fonts.addEventListener("loadingdone", onSharedFontsDone);
  }
  fontCallbacks.add(fn);
  return () => {
    fontCallbacks.delete(fn);
    if (fontCallbacks.size === 0 && fontListenerAttached) {
      fontListenerAttached = false;
      fonts.removeEventListener?.("loadingdone", onSharedFontsDone);
    }
  };
}

/**
 * A tile's name. A phrase wider than the name's line takes a break opportunity (`<wbr>`) between
 * its pieces. A name that is one phrase has them always, since a phrase that starts its line breaks
 * only when it does not fit, so most names are never measured. In a name of several, each phrase is
 * measured on its own, on one line, in the name's own font, and never
 * with its `<wbr>`s, which Chromium honours even under `white-space: nowrap`. The measure is taken
 * again when the line's size changes and when a font finishes loading; before the first one (a
 * server render) no phrase has any. Widths are layout widths, so a surface that scales as it
 * unfolds measures the same as at rest.
 */
export function PhraseText({ text }: { text: string }) {
  const parts = useMemo(() => text.split(/(\s+)/).filter((part) => part !== ""), [text]);
  const breakable = useMemo(
    () =>
      parts.length > 1 &&
      parts.some((part) => !SPACE.test(part) && HAN.test(part) && phrasePieces(part).length > 1),
    [parts],
  );
  const ref = useRef<HTMLSpanElement>(null);
  const [wide, setWide] = useState<readonly number[]>([]);
  const lastMeasuredRef = useRef<{ width: number; key: string; parts: readonly string[] } | null>(
    null,
  );

  useLayoutEffect(() => {
    if (!breakable) {
      lastMeasuredRef.current = null;
      setWide((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const line = ref.current?.parentElement;
    if (!line) return;
    const nativeRO = hasNativeResizeObserver();
    const measure = (entryWidth?: number, force = false) => {
      const key = fontStyleKey(line);
      const ctx = nativeRO ? getMeasureCtx() : null;
      let cached = ctx ? cachedFontStyles.get(key) : undefined;
      if (ctx && !cached) {
        const style = getComputedStyle(line);
        const font =
          style.font ||
          `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        cached = {
          font,
          ls: parseFloat(style.letterSpacing) || 0,
          padX: (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0),
        };
        cachedFontStyles.set(key, cached);
      }
      // Match HEAD: line.clientWidth (padding box) so wrapping matches previous behaviour identically.
      const width =
        entryWidth !== undefined && entryWidth > 0
          ? Math.round(entryWidth + (cached?.padX ?? 0))
          : line.clientWidth;
      if (width === 0) return;
      const last = lastMeasuredRef.current;
      if (!force && last && last.width === width && last.key === key && last.parts === parts) {
        return;
      }
      lastMeasuredRef.current = { width, key, parts };
      if (ctx && cached) {
        ctx.font = cached.font;
        const ls = cached.ls;
        const next: number[] = [];
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i]!;
          if (SPACE.test(part) || !HAN.test(part)) continue;
          const measured = ctx.measureText(part).width + Math.max(0, chars(part) - 1) * ls;
          if (measured > width) next.push(i);
        }
        setWide((prev) => (sameList(prev, next) ? prev : next));
        return;
      }
      const probe = document.createElement("span");
      probe.setAttribute("aria-hidden", "true");
      probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap";
      line.appendChild(probe);
      const next = parts.flatMap((part, i) => {
        if (SPACE.test(part)) return [];
        probe.textContent = part;
        return probe.offsetWidth > width ? [i] : [];
      });
      probe.remove();
      setWide((prev) => (sameList(prev, next) ? prev : next));
    };
    if (!nativeRO) measure(undefined, true);
    const unobserveLine = observePhraseLine(line, (w) => measure(w));
    const unsubFonts = subscribePhraseFont(() => measure(undefined, true));
    return () => {
      unobserveLine();
      unsubFonts();
    };
  }, [parts, breakable]);

  return (
    <span ref={ref}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {parts.length === 1 || wide.includes(i)
            ? phrasePieces(part).map((piece, k) => (
                <Fragment key={k}>
                  {k > 0 && <wbr />}
                  {piece}
                </Fragment>
              ))
            : part}
        </Fragment>
      ))}
    </span>
  );
}
