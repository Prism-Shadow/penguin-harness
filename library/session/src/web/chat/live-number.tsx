/**
 * A figure of the conversation that counts to its new value while the reader watches a run, and
 * shows it at once otherwise: at first, as the history loads, and for another conversation
 * (`scope`).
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
  // A change that is not counted mounts the number anew, which shows it settled. It counts only if
  // the figure was already counting before.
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
 * A figure's place, `ch` digits wide by its value alone, so nothing moves as a run starts or ends.
 * Contained: each step is laid out in this box, and not with the whole page.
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
