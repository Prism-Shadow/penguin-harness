import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

/*
 * Where a tile's name may break. `word-break: keep-all` breaks Chinese at spaces and punctuation
 * only; a phrase (the text between two spaces) too wide for its line may also break between two of
 * its words, never one character into a word. The same as the UI package's `PhraseText`.
 */

/**
 * The words are `Intl.Segmenter`'s, corrected for short names: single characters in a row are most
 * often one word it does not know, and one alone belongs to the word before it at the end of a run,
 * else to the word after it. Without a segmenter `keep-all` alone decides.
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

/** A phrase cut into the pieces a line may break between. */
function phrasePieces(text: string): string[] {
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

let canvas: CanvasRenderingContext2D | null | undefined;

/** Which of `parts` are wider than `line`; null where nothing can be measured. */
function widerThan(line: HTMLElement, parts: readonly string[]): number[] | null {
  const width = line.clientWidth;
  if (width === 0) return null;
  if (canvas === undefined) canvas = document.createElement("canvas").getContext("2d");
  if (canvas === null) return null;
  const { font, letterSpacing } = getComputedStyle(line);
  canvas.font = font;
  const spacing = parseFloat(letterSpacing) || 0;
  const wide = (part: string) =>
    HAN.test(part) && canvas!.measureText(part).width + (chars(part) - 1) * spacing > width;
  return parts.flatMap((part, i) => (wide(part) ? [i] : []));
}

/**
 * A tile's name with its break opportunities (`<wbr>`). A name of one phrase has them always, since
 * it breaks only when it does not fit. In a name of several each phrase is measured in the name's
 * own font, again when the line's size changes and when a font has loaded.
 */
export function PhraseText({ text }: { text: string }) {
  const parts = useMemo(() => text.split(/(\s+)/).filter((part) => part !== ""), [text]);
  const ref = useRef<HTMLSpanElement>(null);
  const [wide, setWide] = useState<readonly number[]>([]);

  useLayoutEffect(() => {
    const line = ref.current?.parentElement;
    if (parts.length === 1 || !line || !parts.some((part) => phrasePieces(part).length > 1)) return;
    const measure = () => {
      const next = widerThan(line, parts);
      if (next !== null) setWide((prev) => (sameList(prev, next) ? prev : next));
    };
    if (typeof ResizeObserver === "undefined") return;
    // Committed before the frame is painted, so no name is seen breaking twice.
    const resize = new ResizeObserver(() => flushSync(measure));
    resize.observe(line);
    document.fonts?.addEventListener("loadingdone", measure);
    return () => {
      resize.disconnect();
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [parts]);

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
