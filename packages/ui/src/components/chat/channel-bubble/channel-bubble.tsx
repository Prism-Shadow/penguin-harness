/**
 * A company channel's stream, drawn the way every chat client draws one: `ChannelRun` is one
 * sender's run of consecutive messages, and `ChannelBubble` is one message in it.
 *
 * Somebody else's run stands on the left: the avatar once, top-aligned so that it sits beside the
 * sender's name — with whatever the caller hangs after the name, such as a relay chip — and the
 * run's bubbles under both, in the column the name starts. Who is speaking is one mark, so the two
 * halves of it stay on one line: an avatar tied to the run's last bubble would drift a screenful
 * below its own name as soon as a message runs long. The reader's own run stands on the right in
 * its own tint, with no avatar and no name; a screen reader hears `ownLabel` instead, since a side
 * and a colour are not something every reader can read.
 *
 * Each bubble carries its own time in its bottom-right corner, with a spacer on the body’s last
 * line: it lands beside the words, or under their last line, and it never
 * overlaps the body. A time that only appeared on hover would be one a touch reader never sees, and
 * one time per run would leave every later message in a long run unstamped. The body is Markdown in
 * the compact reading box; what the caller renders into it is its own (a channel keeps its
 * `@mentions` as chips), and `footer` sits under it — the chips for what the message refers to.
 *
 * The two surfaces. Somebody else's bubble is the neutral fill. The reader's own is the accent's
 * tint, the fill the person's own prompt takes in a conversation, rather than a status tone,
 * because which side of a conversation wrote a message is an identity, not a judgement. With the
 * theme's own accent that tint is a gray as well, and the two sides are told apart by their side
 * and the avatar. A message that names the reader is marked by its mention chip alone: a tinted
 * bubble would read as a state of the whole message.
 *
 * channel-bubble.css deepens the inline-code chip and the table rules inside a bubble, which the
 * Markdown typography prints in the neutral tint the bubble itself is drawn in.
 */
import type { ReactNode } from "react";
import { ICON_GAP } from "../../../icon-scale";
import { AgentAvatar } from "../../icons/avatars/agent-avatar";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import "../../content/prose/prose.css";
import "./channel-bubble.css";

/** Who speaks a run. */
export interface ChannelSender {
  /** An employee (the Agent mascot in its colour) or a person (the person glyph on the foreground ink). */
  kind: "agent" | "user";
  /** The stable id: an agent's colour hashes it. */
  id: string;
  /** The display name: the run's header. */
  name: string;
}

/**
 * The avatar that leads somebody else's run, in pixels: a chat product's size rather than the
 * icon scale's, large enough to recognise a face at a glance, as every messenger draws it.
 */
export const CHANNEL_RUN_AVATAR_PX = 36;

/** The person glyph on a person's tile: the user avatar's share of its box. */
const PERSON_GLYPH_PX = Math.round(CHANNEL_RUN_AVATAR_PX * 0.6);

/** The run's leading tile. Decorative: the name beside it is what names the sender. */
function SenderAvatar({ sender }: { sender: ChannelSender }) {
  if (sender.kind === "agent") {
    return (
      <AgentAvatar id={sender.id} size={CHANNEL_RUN_AVATAR_PX} className="shrink-0 rounded-lg" />
    );
  }
  return (
    <span
      aria-hidden
      // A person's tile, the same size as an employee's face beside it: the default person
      // glyph, never a letter of the name, which the run's header already shows.
      data-default-avatar="user"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-fg text-canvas"
    >
      <GlyphIcon d={ICONS.user} size={PERSON_GLYPH_PX} />
    </span>
  );
}

export interface ChannelRunProps {
  /** Who is speaking. */
  sender: ChannelSender;
  /** The reader's own run: on the right, in its own tint, with neither an avatar nor a name. */
  own?: boolean;
  /**
   * What a screen reader hears in place of the name on the reader's own run ("You"); the sender's
   * name when omitted.
   */
  ownLabel?: string;
  /** After the name on somebody else's run: a relay chip, with its tooltip. */
  meta?: ReactNode;
  /**
   * The run's leading picture in place of the sender's default tile — an employee's own avatar,
   * which only the app knows. Drawn at the tile's size (`CHANNEL_RUN_AVATAR_PX`).
   */
  avatar?: ReactNode;
  /** The run's bubbles, in order. */
  children: ReactNode;
}

/** One sender's run of consecutive messages. */
export function ChannelRun({
  sender,
  own = false,
  ownLabel,
  meta,
  avatar,
  children,
}: ChannelRunProps) {
  return (
    <div className={`flex items-start ${ICON_GAP.card} py-1.5`}>
      {!own && (avatar ?? <SenderAvatar sender={sender} />)}
      <div className={`flex min-w-0 flex-1 flex-col gap-1 ${own ? "items-end" : "items-start"}`}>
        {own ? (
          <span className="sr-only">{ownLabel ?? sender.name}</span>
        ) : (
          <div className={`flex max-w-full flex-wrap items-baseline ${ICON_GAP.row} px-1 text-xs`}>
            <span className="truncate font-semibold text-fg-muted">{sender.name}</span>
            {meta}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** The two bubble surfaces; the module comment says why the reader's own is the accent's tint. */
const SURFACE = {
  other: "bg-fill-neutral text-fg",
  own: "bg-accent-tint text-fg",
} as const;

/**
 * A bubble's corners: 2xl all round, except on the last bubble of a run, where the corner nearest
 * the run's tail is squared — bottom-left on somebody else's side of the stream, bottom-right on
 * the reader's own. Every corner is named rather than layering a per-corner utility over the
 * all-corner one, so the result does not depend on which of the two the stylesheet emits last.
 */
function corners(own: boolean, last: boolean): string {
  if (!last) return "rounded-2xl";
  return own
    ? "rounded-bl-2xl rounded-br-sm rounded-tl-2xl rounded-tr-2xl"
    : "rounded-bl-sm rounded-br-2xl rounded-tl-2xl rounded-tr-2xl";
}

export interface ChannelBubbleProps {
  /** The reader's own message: its side's tint and its tail corner. */
  own?: boolean;
  /** The last bubble of its run: the corner nearest the run's tail is squared. */
  last?: boolean;
  /** The clock time printed at the bubble's end ("14:05"). */
  time: string;
  /** What a screen reader hears for the time, in place of the printed clock ("Sent at …"). */
  timeLabel: string;
  /** The full date and time, the printed clock's tooltip. */
  timeTooltip?: string;
  /** Under the body, inside the bubble: the chips for what the message refers to. */
  footer?: ReactNode;
  /** The element id, so a reference elsewhere in the stream can scroll to this message. */
  id?: string;
  /** The message body, rendered into the compact Markdown reading box. */
  children: ReactNode;
}

/** One message of a run. */
export function ChannelBubble({
  own = false,
  last = false,
  time,
  timeLabel,
  timeTooltip,
  footer,
  id,
  children,
}: ChannelBubbleProps) {
  return (
    <div
      id={id}
      data-side={own ? "own" : "other"}
      className={`channel-bubble relative max-w-[88%] px-3 py-1.5 text-base leading-relaxed sm:max-w-[75%] sm:text-sm ${corners(own, last)} ${own ? SURFACE.own : SURFACE.other}`}
    >
      <div className="min-w-0">
        <div className="md-body md-compact">{children}</div>
        {footer != null && (
          <>
            {footer}
            <span aria-hidden className="channel-time-gap" />
          </>
        )}
      </div>
      <span
        data-tooltip={timeTooltip}
        className="absolute bottom-1.5 right-3 text-xs tabular-nums text-tone-neutral-fg"
      >
        <span className="sr-only">{timeLabel}</span>
        <span aria-hidden>{time}</span>
      </span>
    </div>
  );
}
