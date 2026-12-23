/**
 * A statistic of the conversation (its tokens, its cost) that counts to its new value on
 * the kit's `AnimatedNumber` (effects.default, tabular figures) when it changes while the reader
 * watches it run, and shows the value at once otherwise: on first paint, while the history loads
 * (a placeholder giving way to the loaded total is not a change anyone watched), and for another
 * conversation (`scope`). Reduced motion shows it at once too (the kit's own rule).
 */
import { useState, type ReactNode } from "react";
import { AnimatedNumber } from "@prismshadow/penguin-kit";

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
  return <AnimatedNumber key={seen.epoch} value={value} formatter={format} className={className} />;
}

/**
 * The place of a figure, `ch` digits wide. The caller takes the width from the value alone, never
 * from whether a run is on: nothing beside it moves when one starts or ends.
 *
 * Its size is fixed and contained, so each figure on the way is laid out inside this box alone, not
 * with the whole page (a turn of 60 tools counts about a thousand).
 */
export function FigureRoom({ ch, children }: { ch: number; children: ReactNode }) {
  return (
    <span
      className="inline-block h-lh text-start align-bottom [contain:size_layout]"
      style={{ width: `${ch}ch` }}
    >
      {children}
    </span>
  );
}
