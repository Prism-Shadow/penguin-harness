/**
 * Messages the person has sent that are still waiting to go out — a steer the running agent has
 * not taken in yet — as a quiet tray on the composer's top edge rather than as conversation:
 * they are not part of the conversation until they are delivered, and then they appear there as
 * the person's own message bubbles.
 *
 * - `QueuedTray` is the frame: inset from the composer card's sides on a muted surface, its open
 *   bottom meeting the card's top border, so it reads as part of the composer rather than as a
 *   notice. Place it directly above the card. Its width is the composer's, never its text's: a
 *   one-line text would otherwise widen a grid or flex parent and push the page sideways.
 * - `QueuedRow` is one message on one line: its status word as plain text (no pill), its text cut
 *   to one line, what the text cannot show (its images and files, counted) and its actions,
 *   always in view. On a narrow screen the text gives way first, then the counts; the status
 *   and the actions keep their size. Every row has the same height, so a row leaving never moves the others.
 * - `QueuedRowAction` is a row's text action: the row's small muted ink, underlined on hover, so
 *   the actions stay quieter than the message they act on.
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";

export function QueuedTray({
  label,
  className = "",
  children,
}: {
  /** The list's accessible name: what is waiting, e.g. "Queued steering". */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <ul
      aria-label={label}
      className={`anim-fade relative mx-3 -mb-px flex min-w-0 flex-col [contain:inline-size] rounded-t-lg border border-b-0 border-line-muted bg-surface-muted px-3 py-1 ${className}`}
    >
      {children}
    </ul>
  );
}

export function QueuedRow({
  status,
  text,
  meta,
  actions,
}: {
  /** The waiting state, as words: "Queued". */
  status: string;
  /** The message's text; shown on one line, cut with an ellipsis. */
  text: string;
  /** What the text cannot show, e.g. "2 images · 1 file". */
  meta?: string;
  /** The row's actions, kept in view: `QueuedRowAction`s, icon buttons. */
  actions?: ReactNode;
}) {
  const line = text.replace(/\s+/g, " ").trim();
  return (
    <li className="flex h-8 min-w-0 items-center gap-2 text-sm">
      <span className="shrink-0 text-xs text-fg-subtle">{status}</span>
      <span className="min-w-0 flex-1 truncate text-fg-muted">{line}</span>
      {meta !== undefined && meta !== "" && (
        <span className="min-w-0 truncate text-xs text-fg-subtle">{meta}</span>
      )}
      {actions !== undefined && <span className="flex shrink-0 items-center gap-1">{actions}</span>}
    </li>
  );
}

export function QueuedRowAction({
  className = "",
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return (
    <button
      type="button"
      {...props}
      className={`shrink-0 whitespace-nowrap rounded-sm px-1 text-xs text-fg-muted underline-offset-2 transition-colors duration-150 hover:text-fg hover:underline disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    />
  );
}
