/**
 * What an icon wears on its corner where there is no room for a word: a dock's button, a card (and
 * beside the phone's menu button, too small to wear it). It is a count, or a state as an icon with a
 * shape of its own; a bare dot says only that something waits, and stands only on a folded sidebar's
 * rows and its button, where a number would cover the icon (`CornerDot`). It is hidden from
 * assistive technology: what wears it says the same in its own name and its tooltip.
 */
import type { Ref } from "react";
import { cn, StatusIcon, type RunStatus } from "@prismshadow/penguin-kit";

/** A count, up to the `most` shown in full; past it the exact number is in the name and the hint. */
export const shownCount = (count: number, most = 99): string =>
  count > most ? `${most}+` : String(count);

/**
 * How many things wait behind it: "something is waiting" without "how much" would send the reader
 * to open it just to look. It hangs over the corner, so the icon under it can still be told.
 */
export function CornerCount({
  count,
  most,
  tone = "neutral",
  className,
  ref,
}: {
  count: number;
  /** The most it shows in full: 9 where the icon is small and a longer number would cover it. */
  most?: number;
  /** `attention`: someone asks for the reader (a mention). */
  tone?: "neutral" | "attention";
  className?: string;
  ref?: Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={ref}
      aria-hidden
      data-corner-count
      className={cn(
        "pointer-events-none absolute -end-1 -top-1 min-w-4 rounded-full px-1 text-center text-xs leading-4 font-semibold ring-1 ring-background tabular-nums transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        // Opaque, since it stands over a coloured icon, and pale enough for the text's own colour;
        // the hairline parts it from the fill of a selected entry, which is close to it.
        tone === "attention"
          ? "bg-[color-mix(in_oklab,var(--warning)_45%,var(--background))] text-foreground"
          : "bg-[color-mix(in_oklab,var(--muted-foreground)_25%,var(--background))] text-foreground",
        className,
      )}
    >
      {shownCount(count, most)}
    </span>
  );
}

/**
 * Something waits behind it, which its button's name and hint tell. On the drawing's own corner,
 * however large the button is, so the two read as one. Its size is whole pixels: any other is
 * drawn a pixel wider than high, or higher.
 */
export function CornerDot({
  tone = "neutral",
  row = false,
  ref,
}: {
  /** `attention`: someone asks for the reader (a mention). */
  tone?: "neutral" | "attention";
  /** In a folded sidebar row's cell: beside a coloured drawing, clear of the row's rounded corner.
   * Placed from the middle, since a finger's row is taller and its drawing is not. */
  row?: boolean;
  ref?: Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={ref}
      aria-hidden
      data-corner-dot
      className={cn(
        "pointer-events-none absolute size-[round(calc(var(--spacing)*1.5),1px)] rounded-full transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        row
          ? "end-0.5 top-[calc(50%-var(--spacing)*2.75)]"
          : "start-[calc(50%+var(--spacing)*0.875)] bottom-[calc(50%+var(--spacing)*0.875)]",
        tone === "attention" ? "bg-warning" : "bg-info",
      )}
    />
  );
}

/** A state on the corner, by its shape: an hourglass waits for someone, a turning ring runs. */
export function CornerStatus({ status, className }: { status: RunStatus; className?: string }) {
  return (
    <span
      aria-hidden
      data-corner-status={status}
      className={cn(
        "pointer-events-none absolute end-0 top-0 flex rounded-full bg-background p-px",
        className,
      )}
    >
      <StatusIcon status={status} className="size-2.75" />
    </span>
  );
}
