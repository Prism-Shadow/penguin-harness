/**
 * What an icon wears on its corner where there is no room for a word: a folded sidebar row, a dock's
 * button, a card (and beside the phone's menu button, too small to wear it). It is a count, or a
 * state as an icon with a shape of its own; a bare dot says nothing but its colour, and stands only
 * on a folded sidebar row, where a number would cover the icon (`CornerDot`). It is hidden from
 * assistive technology: what wears it says the same in its own name and its tooltip.
 */
import type { ComponentType, Ref, SVGProps } from "react";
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
 * Something waits behind a folded sidebar row. Such a row has its icon and nothing beside it, so how
 * much waits is in the row's hint and name, and at the open row's end.
 */
export function CornerDot({
  tone = "neutral",
  ref,
}: {
  /** `attention`: someone asks for the reader (a mention). */
  tone?: "neutral" | "attention";
  ref?: Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={ref}
      aria-hidden
      data-corner-dot
      className={cn(
        // Clear of the row's own rounded corner, which would cut it.
        "pointer-events-none absolute end-0.5 top-0.5 size-1.5 rounded-full transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        tone === "attention" ? "bg-warning" : "bg-info",
      )}
    />
  );
}

const CORNER_ICON = "pointer-events-none absolute end-0 top-0 flex rounded-full bg-background p-px";

/** A state on the corner, by its shape: an hourglass waits for someone, a turning ring runs. */
export function CornerStatus({ status, className }: { status: RunStatus; className?: string }) {
  return (
    <span aria-hidden data-corner-status={status} className={cn(CORNER_ICON, className)}>
      <StatusIcon status={status} className="size-2.75" />
    </span>
  );
}

/** What else an icon says on its corner, in the quiet tone. */
export function CornerIcon({
  icon: Icon,
  className,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-corner-icon
      className={cn(CORNER_ICON, "text-muted-foreground", className)}
    >
      <Icon className="size-2.75" />
    </span>
  );
}
