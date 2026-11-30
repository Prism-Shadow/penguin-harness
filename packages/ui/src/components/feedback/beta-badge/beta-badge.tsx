/**
 * The beta tag: a small bordered label that qualifies the word it rides on ("Company" in
 * the work-mode switch) rather than reporting a state, so it must not read as a status badge —
 * hence the muted ink and hairline, and no tone. On the smallest text rung.
 *
 * The `Segmented` option folds the tag into its accessible name.
 */
export function BetaBadge({ label, title }: { label: string; title?: string }) {
  return (
    <span
      {...(title !== undefined ? { "data-tooltip": title, "data-tooltip-extra": true } : {})}
      className="whitespace-nowrap rounded-sm border border-line-emphasis px-0.5 py-px text-xs font-medium leading-none text-fg-muted"
    >
      {label}
    </span>
  );
}
