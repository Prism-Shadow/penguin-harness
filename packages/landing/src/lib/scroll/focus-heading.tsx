/**
 * A section heading in two tones, the point in the page's ink and the rest of the sentence in
 * grey, whose words come into focus one after another the first time it scrolls in.
 *
 * It is plain text in one heading element: words are spans that only change opacity, so nothing
 * moves and lines break as they would without it. A word waiting is faint, not hidden, and only a
 * heading still below the screen ever waits.
 */
import { useEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { usePrefersReducedMotion } from "../reduced-motion";
import "./focus-heading.css";

/** The words of a text with whatever follows each, in order: joined, they are the text. */
export function wordsOf(text: string): string[] {
  const words: string[] = [];
  for (const { segment, isWordLike } of new Intl.Segmenter(undefined, {
    granularity: "word",
  }).segment(text)) {
    if (isWordLike || words.length === 0) words.push(segment);
    else words[words.length - 1] += segment;
  }
  return words;
}

export function FocusHeading({
  point,
  rest,
  as: Tag = "h2",
  className = "",
}: {
  point: string;
  /** Follows the point in grey, in the same heading. */
  rest?: string;
  as?: "h2" | "h3";
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced || !("IntersectionObserver" in window)) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    el.dataset.focus = "waiting";
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Also when it is already past: a jump down the page leaves no faint heading behind.
        if (!entry || (!entry.isIntersecting && entry.boundingClientRect.top > 0)) return;
        el.dataset.focus = "clear";
        observer.disconnect();
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      delete el.dataset.focus;
    };
  }, [reduced]);
  const parts = useMemo(() => [wordsOf(point), rest ? wordsOf(rest) : []] as const, [point, rest]);
  const word = (text: string, index: number) => (
    <span key={index} className="focus-word" style={{ "--word": index } as CSSProperties}>
      {text}
    </span>
  );
  return (
    <Tag ref={ref} className={className}>
      {parts[0].map(word)}
      {parts[1].length > 0 && (
        <span className="text-gray-500 dark:text-gray-400">
          {/^[\x20-\x7e]/.test(rest!) ? " " : ""}
          {parts[1].map((text, i) => word(text, parts[0].length + i))}
        </span>
      )}
    </Tag>
  );
}
