/**
 * A statistic of the conversation (its tokens, its cost) that counts to its new value on
 * the kit's `AnimatedNumber` (effects.default, tabular figures) when it changes while the reader
 * watches it run, and shows the value at once otherwise: on first paint, while the history loads
 * (a placeholder giving way to the loaded total is not a change anyone watched), and for another
 * conversation (`scope`). Reduced motion shows it at once too (the kit's own rule).
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatedNumber, timingOf } from "@prismshadow/penguin-kit";

export function LiveNumber({
  value,
  format,
  counting,
  scope,
  className,
}: {
  value: number;
  /** Formats the figure, which is fractional while it counts. */
  format: (value: number) => string;
  /** Whether a change now is one to count: the conversation is loaded and on screen. */
  counting: boolean;
  /** The conversation the figure belongs to: a new one shows its own figure at once. */
  scope: string | null;
  className?: string;
}) {
  // Each change that is not counted mounts the number afresh, which shows it settled. A change
  // counts only when the figure was already counting before it, so the render that finishes a
  // load (the loaded total arriving with `counting` turning on) does not count up from zero.
  const [seen, setSeen] = useState({ value, scope, counting, epoch: 0 });
  if (seen.value !== value || seen.scope !== scope || seen.counting !== counting) {
    const counted = counting && seen.counting && seen.scope === scope;
    setSeen({
      value,
      scope,
      counting,
      epoch: counted || seen.value === value ? seen.epoch : seen.epoch + 1,
    });
  }
  return (
    <AnimatedNumber key={seen.epoch} value={value} formatter={format} className={className} />
  );
}

/**
 * Room for a figure's longest form (5ch: `999.9k`, `$0.123`) while it may count, so the figures on
 * the way do not push what stands beside it. The room goes a moment after `counting` ends,
 * when the last count has settled: at once, that count would make the figure jump.
 */
export function CountRoom({ counting, children }: { counting: boolean; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [kept, setKept] = useState(counting);
  if (counting && !kept) setKept(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (counting || !kept || !el) return;
    // Twice the spring's length: a count retargeted on the way settles later than one from rest.
    const wait = 2 * (Number(timingOf(el, "effects-default").duration) || 0);
    const timer = setTimeout(() => setKept(false), wait);
    return () => clearTimeout(timer);
  }, [counting, kept]);
  return (
    <span ref={ref} className={`inline-block text-start ${kept ? "min-w-[5ch]" : ""}`}>
      {children}
    </span>
  );
}
