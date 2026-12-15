/**
 * The transcript's messages that are not the agent's reply (that one is `AssistantText`): what
 * the person sent, and the one-line notices the run leaves between turns.
 *
 * - `MessageRow` is a message the person sent: a column on the right, with its footer under it.
 *   A prompt and a steer sent into a running Task are the same row: what the person wrote looks
 *   the same wherever it lands. Its entrance can be turned off for a row that takes the place of
 *   one already on screen, so the message does not play its arrival twice.
 * - `MessageBubble` is the chrome, in two variants: `user`, the person's text in a bubble tinted
 *   by the accent; and `notice`, a quiet mono line — an abort, a model request retrying or failed — in the muted
 *   ink: a bracketed label and its cause ("[Aborted]: …"), a long text clamped to three lines
 *   with an Expand, and its presses as bracketed text actions after it ("[Retry]"). The web
 *   addresses in a notice's text are links (`LinkedText`): a cause often carries a provider's or
 *   a hook's URL. A line the caller composes (a countdown in it) stays one run of text, as the
 *   caller drew it. The `user` bubble, the person's own words, carries the `ui-edge` hook, so a
 *   theme that draws the edge of what a person wrote draws theirs. The person's own words sit
 *   on the accent's tint, so they follow the accent the person chose; with the theme's own accent
 *   that tint is a gray.
 * - `MessageAttachments` holds what a prompt carried, above its text: the images and the files,
 *   each an `AttachmentList` row (attachments.tsx), in the order the composer showed them.
 * - `MessageMeta` is the footer: the time, the caller's text actions and a copy button. From `sm`
 *   up they are invisible but take their room (`opacity-0`, not `hidden`), and surface while the
 *   pointer is over the row or focus is inside it — hover alone would leave a keyboard user a
 *   copy button that is focusable but never shown, and `hidden` would shove everything below
 *   down each time it appeared. Below `sm` they are always shown: touch has no hover. A status —
 *   a steer still waiting to be delivered — is plain text that stays shown at the start of the
 *   footer; the footer keeps one height with or without it, so the row does not move when the
 *   status goes.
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

/** How far a bubble may reach across the transcript. */
const WIDTH = "max-w-[88%] md:max-w-[75%]";

/** A message the person sent: right-aligned, with its footer under it. */
export function MessageRow({
  animate = true,
  children,
}: {
  /** False for a row that replaces one already shown in its place: it appears without its entrance. */
  animate?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`${animate ? "anim-msg " : ""}group my-4 flex flex-col items-end`}>
      {children}
    </div>
  );
}

export type MessageBubbleVariant = "user" | "notice";

export interface MessageBubbleProps {
  variant: MessageBubbleVariant;
  /** The message's text. */
  children?: ReactNode;
  /** `notice`: `neutral` for an abort or a failed request, `attention` for a reconnect. */
  tone?: "neutral" | "attention";
  /** `notice`: text actions at the end of the line (Retry). */
  actions?: ReactNode;
}

export function MessageBubble({
  variant,
  children,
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

/**
 * A message's footer: a status that stays shown, then — on hover or focus — its time, the
 * caller's text actions and a copy button when there is text to copy.
 */
export function MessageMeta({
  time,
  copy,
  status,
  actions,
  align = "end",
}: {
  /** When the message was sent, formatted by the caller. */
  time?: string;
  /** What the copy button copies, and its name. An image has nothing to copy, so no button. */
  copy?: { text: string; label: string };
  /** A state the message is still in, as plain text that is always shown (a steer not delivered yet). */
  status?: string;
  /** Text actions, set between the time and the copy button (a waiting steer's Interrupt and Recall). */
  actions?: ReactNode;
  /** Which edge the footer keeps to: the message's side. */
  align?: "start" | "end";
}) {
  return (
    <div
      className={`flex h-5 items-center gap-2 ${align === "end" ? "justify-end" : "justify-start"}`}
    >
      {status !== undefined && <span className="text-xs text-fg-subtle">{status}</span>}
      <span className="flex items-center gap-2 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 sm:opacity-0">
        {time !== undefined && <span className="text-xs text-fg-subtle">{time}</span>}
        {actions}
        {copy !== undefined && <CopyButton text={copy.text} label={copy.label} />}
      </span>
    </div>
  );
}
