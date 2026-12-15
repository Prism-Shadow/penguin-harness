/**
 * The transcript's messages that are not the agent's reply (that one is `AssistantText`): what
 * the person sent, and the one-line notices the run leaves between turns.
 *
 * - `MessageRow` is a message the person sent: a column on the right, with its footer under it.
 *   A prompt that starts a Task takes a turn's room; a steer delivered inside a running Task is
 *   tighter, since it starts nothing.
 * - `MessageBubble` is the chrome, in three variants: `user`, the prompt's text in a bubble
 *   tinted by the accent; `steering`, a smaller bordered chip on the same tint for a steer, marked
 *   by the person glyph and a short label, with the images and files it carried inside it; and
 *   `notice`, a quiet mono line — an abort, a model request retrying or failed — in the muted
 *   ink: a bracketed label and its cause ("[Aborted]: …"), a long text clamped to three lines
 *   with an Expand, and its presses as bracketed text actions after it ("[Retry]"). The web
 *   addresses in a notice's text are links (`LinkedText`): a cause often carries a provider's or
 *   a hook's URL. A line the caller composes (a countdown in it) stays one run of text, as the
 *   caller drew it. The two boxed variants, the person's own words, carry the `ui-edge` hook, so
 *   a theme that draws the edge of what a person wrote draws theirs. The person's own words sit
 *   on the accent's tint, so they follow the accent the person chose; with the theme's own accent
 *   that tint is a gray.
 * - `MessageAttachments` holds what a prompt carried, above its text: the images and the files,
 *   each an `AttachmentList` row (attachments.tsx), in the order the composer showed them.
 * - `MessageMeta` is the footer: the time and a copy button. From `sm` up it is invisible but
 *   takes its room (`opacity-0`, not `hidden`), and surfaces while the pointer is over the row or
 *   focus is inside it — hover alone would leave a keyboard user a copy button that is focusable
 *   but never shown, and `hidden` would shove everything below down each time it appeared. Below
 *   `sm` it is always shown: touch has no hover.
 *
 * Wrapping: a message is `wrap-anywhere` — long unbroken strings (attachment paths, long URLs)
 * wrap inside the bubble on a narrow screen instead of overflowing, and unlike `break-words` it
 * also shrinks the min-content width, so a pathological token cannot stretch the bubble itself.
 * Ordinary words still break only when a token cannot fit on a line.
 */
import type { ReactNode } from "react";
import { CopyButton } from "../../actions/copy-button/copy-button";
import { ClampedText } from "../../content/clamped-text/clamped-text";
import { LinkedText } from "../../content/linked-text/linked-text";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";

/** How far a bubble may reach across the transcript. */
const WIDTH = "max-w-[88%] md:max-w-[75%]";

/** A message the person sent: right-aligned, with its footer under it. */
export function MessageRow({
  spacing = "turn",
  children,
}: {
  /** `turn` for a prompt; `steer` for a steer inside a running Task. */
  spacing?: "turn" | "steer";
  children?: ReactNode;
}) {
  return (
    <div
      className={`anim-msg group ${spacing === "turn" ? "my-4" : "my-2"} flex flex-col items-end`}
    >
      {children}
    </div>
  );
}

export type MessageBubbleVariant = "user" | "steering" | "notice";

export interface MessageBubbleProps {
  variant: MessageBubbleVariant;
  /** The message's text. */
  children?: ReactNode;
  /** `steering`: the word that marks the chip as a steer, set before its text. */
  label?: string;
  /** `steering`: the images and files it carried (an `AttachmentList`), under its text. */
  attachments?: ReactNode;
  /** `notice`: `neutral` for an abort or a failed request, `attention` for a reconnect. */
  tone?: "neutral" | "attention";
  /** `notice`: text actions at the end of the line (Retry). */
  actions?: ReactNode;
}

export function MessageBubble({
  variant,
  children,
  label,
  attachments,
  tone = "neutral",
  actions,
}: MessageBubbleProps) {
  switch (variant) {
    case "user":
      return (
        <div className={`ui-edge ${WIDTH} rounded-lg bg-accent-tint px-4 py-2.5`}>
          <p className="wrap-anywhere font-sans whitespace-pre-wrap text-base leading-relaxed text-fg">
            {children}
          </p>
        </div>
      );
    case "steering":
      return (
        <div
          className={`ui-edge flex ${WIDTH} flex-col gap-1.5 rounded-md border border-line-emphasis bg-accent-tint px-3 py-1.5`}
        >
          <div className="flex items-start gap-1.5">
            <GlyphIcon d={ICONS.user} className="mt-1 shrink-0 text-fg-subtle" />
            <p className="wrap-anywhere font-sans whitespace-pre-wrap text-sm leading-relaxed text-fg">
              {label !== undefined && (
                <span className="mr-1.5 text-xs font-semibold text-fg">{label}</span>
              )}
              {children}
            </p>
          </div>
          {attachments}
        </div>
      );
    case "notice":
      return (
        <p
          className={`anim-msg my-1 font-mono text-xs ${
            tone === "attention" ? "text-tone-attention-fg" : "text-fg-muted"
          } ${actions !== undefined ? "flex flex-wrap items-center gap-x-2 gap-y-1" : ""}`}
        >
          {typeof children === "string" ? (
            <ClampedText>
              <LinkedText text={children} />
            </ClampedText>
          ) : (
            // One flex item, so the parts of a composed line do not take the row's gaps.
            <span className="min-w-0">{children}</span>
          )}
          {actions !== undefined && (
            <span className="flex shrink-0 items-center gap-3">{actions}</span>
          )}
        </p>
      );
  }
}

/**
 * What a prompt carried, above its text bubble: the caller's attachment rows (images, then
 * files), on the bubble's width and its edge.
 */
export function MessageAttachments({ children }: { children?: ReactNode }) {
  return <div className={`${WIDTH} mb-1.5 flex flex-col items-end gap-2`}>{children}</div>;
}

/** A message's footer: its time, and a copy button when there is text to copy. */
export function MessageMeta({
  time,
  copy,
  align = "end",
}: {
  /** When the message was sent, formatted by the caller. */
  time?: string;
  /** What the copy button copies, and its name. An image has nothing to copy, so no button. */
  copy?: { text: string; label: string };
  /** Which edge the footer keeps to: the message's side. */
  align?: "start" | "end";
}) {
  return (
    <div
      className={`flex h-5 items-center gap-2 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 sm:opacity-0 ${
        align === "end" ? "justify-end" : "justify-start"
      }`}
    >
      {time !== undefined && <span className="text-xs text-fg-subtle">{time}</span>}
      {copy !== undefined && <CopyButton text={copy.text} label={copy.label} />}
    </div>
  );
}
