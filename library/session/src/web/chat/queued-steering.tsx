/**
 * Messages sent into the running Task that have not gone out yet, as quiet rows on the composer's
 * top edge — not as conversation: until it is delivered a steer is a message waiting to go out,
 * and once delivered it appears in the transcript as the person's own bubble, where the agent
 * received it. A row leaves in the same update that adds that bubble (pending-steering.ts in
 * the stream), so the message is never shown twice or not at all.
 *
 * A steer's row says 「排队中」, the message cut to one line, the count of its images and files
 * (the server's mirror carries counts only), and its actions, always in view: Interrupt sends it
 * now, Recall takes it back into the composer, Copy copies its text. A `[use_skills]` block reads
 * as the slash commands that picked the Skills (`/name`), as it was typed.
 *
 * `QueuedMessageLine` is the one row both queues draw: the steers here and the composer's queued
 * follow-ups (chat-input.tsx).
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Clock3Icon, Undo2Icon } from "lucide-react";
import {
  Button,
  CopyButton,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  MotionItem,
  MotionList,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useSwapAnimation,
  watchScrollFade,
} from "@prismshadow/penguin-kit";
import { S, parseSkillsMessage } from "@prismshadow/penguin-web/internal";
import type { PendingSteeringInfo } from "@prismshadow/penguin-server/api";

/** What a queued row offers; each action is left out when its handler is. */
export interface QueuedSteeringActions {
  /** Stops the run and sends this message right after the turn it cut. */
  onInterrupt?: (steerId: string) => void;
  /** Takes the message back into the composer for editing. */
  onRecall?: (steerId: string) => void;
  /** A recall or an interrupt is in flight: the actions wait. */
  disabled?: boolean;
}

/** A message on one line: its runs of white space (blank lines included) as single spaces. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** What a row's text cannot show: its images, recordings and files, counted. */
function attachmentCounts(p: { images: number; audio?: number; files: number }): string {
  const parts: string[] = [];
  if (p.images > 0) parts.push(S.chat.imagesInMessage(p.images));
  if (p.audio) parts.push(S.chat.audioInMessage(p.audio));
  if (p.files > 0) parts.push(S.chat.filesInMessage(p.files));
  return parts.join(" · ");
}

/** A steer's words: the Skills it picked as their slash commands, then what was written. */
function steerText(text: string): { line: string; written: string } {
  const skills = parseSkillsMessage(text);
  if (!skills) return { line: oneLine(text), written: text };
  const commands = skills.skills.map((name) => `/${name}`).join(" ");
  return {
    line: oneLine(skills.rest ? `${commands} ${skills.rest}` : commands),
    written: skills.rest,
  };
}

/** What a queued message's row says of it: its text on one line, and what that cannot show. */
export function queuedWords(p: { text: string } & Parameters<typeof attachmentCounts>[0]) {
  return { text: steerText(p.text).line, meta: attachmentCounts(p) };
}

/**
 * One queued message's row: an optional status ahead of its one line, what it carried after it,
 * and its actions.
 *
 * - Interrupt, when the message can be sent now: text, because what it does is a sentence of its
 *   own; its tooltip says it.
 * - Recall (#287): icon-only, named by the short string and explained by the tooltip. It
 *   withdraws the message server-side and puts it back into the input box. Absent when the
 *   channel offers no recall (old server, or no handler supplied).
 * - Copy, when there is written text to copy.
 */
export function QueuedMessageLine({
  status,
  text,
  meta,
  onRecall,
  onInterrupt,
  copyText,
  disabled,
}: {
  /** A word or two ahead of the line (a steer's 「排队中」). */
  status?: string;
  text: string;
  /** What the text cannot show (image and file counts). */
  meta?: string;
  onRecall?: () => void;
  onInterrupt?: () => void;
  /** What Copy puts on the clipboard (a queued steer's written text); no Copy without it. */
  copyText?: string;
  disabled: boolean;
}) {
  return (
    <Item size="xs" variant="outline">
      {/* One line and no title: the clock stands on that line's centre, not at a title's top. */}
      <ItemMedia variant="icon" className="translate-y-0! self-center! text-muted-foreground">
        <Clock3Icon />
      </ItemMedia>
      <ItemContent>
        {/* On a phone the status has a line of its own: beside it no letter of the message is left. */}
        <ItemDescription className="flex min-w-0 items-baseline gap-x-1.5 @max-sm/queued:flex-wrap">
          {status !== undefined && (
            <span className="shrink-0 font-medium @max-sm/queued:basis-full">{status}</span>
          )}
          <span className="min-w-0 truncate @max-sm/queued:flex-1">{text}</span>
          {meta !== undefined && meta !== "" && <span className="shrink-0">{meta}</span>}
        </ItemDescription>
      </ItemContent>
      {(onInterrupt || onRecall || copyText !== undefined) && (
        <ItemActions>
          {onInterrupt && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button variant="ghost" size="xs" disabled={disabled} onClick={onInterrupt} />
                }
              >
                {S.chat.interruptQueued}
              </TooltipTrigger>
              <TooltipContent>{S.chat.interruptQueuedTitle}</TooltipContent>
            </Tooltip>
          )}
          {onRecall && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={S.chat.recallQueued}
                    disabled={disabled}
                    onClick={onRecall}
                  />
                }
              >
                <Undo2Icon />
              </TooltipTrigger>
              <TooltipContent>{S.chat.recallQueuedTitle}</TooltipContent>
            </Tooltip>
          )}
          {copyText !== undefined && (
            <CopyButton value={copyText} size="icon-xs" aria-label={S.chat.copyMessage} />
          )}
        </ItemActions>
      )}
    </Item>
  );
}

/** A row and the gap under it, as the list measured it; until then, a row of the usual text size. */
const ROW = "var(--row, 3.2rem)";
/**
 * The most of the queue that shows: whole rows up to three tenths of the room, four at the most, and
 * most of one more, which says that there are others.
 */
const MOST = `calc(clamp(${ROW}, round(down, 30cqh, ${ROW}), ${ROW} * 4) + ${ROW} * 0.65)`;

/** Keyed list rows, one kind of queued message: `QueuedSteering`'s, or the follow-ups'. */
export function QueuedList({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <ul
      aria-label={label}
      className={cn("relative flex flex-col gap-1 *:shrink-0 empty:hidden", className)}
    >
      <MotionList>{children}</MotionList>
    </ul>
  );
}

/**
 * Everything that waits, both kinds under one limit. A row more or less, and it glides to its new
 * height with the transcript. Past its greatest height it scrolls: a queue of sixteen would push the
 * message box out of the window. A row that was just queued is brought into view.
 */
export function QueuedMessages({
  ids,
  children,
}: {
  /** Every row's id, in the order they stand. */
  ids: readonly string[];
  children: ReactNode;
}) {
  const glide = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const all = ids.join();
  const seen = useRef<readonly string[]>([]);
  /** The newest row, until it has been brought into view. */
  const fresh = useRef<string | undefined>(undefined);
  useSwapAnimation(glide, all, { height: true, fade: false });
  useLayoutEffect(() => (list.current ? watchScrollFade(list.current, "y") : undefined), []);
  // Measured once the layout stands, never in the commit: a layout read there finds the transcript
  // short of rows that are still to be measured, the browser clamps the view to that, and it is off
  // its end afterwards. By the number of rows: what the list says of its content has the rows in it
  // that are still on their way out or to another place.
  useLayoutEffect(() => {
    const el = list.current;
    const first = el?.querySelector("li");
    if (!el || !first || typeof ResizeObserver === "undefined") return;
    const now = all.split(",");
    fresh.current = now.findLast((id) => !seen.current.includes(id)) ?? fresh.current;
    seen.current = now;
    const size = new ResizeObserver(() => {
      const row = first.getBoundingClientRect().height;
      if (row === 0) return;
      const gap = parseFloat(getComputedStyle(first.parentElement!).rowGap) || 0;
      const pitch = row + gap;
      el.style.setProperty("--row", `${pitch}px`);
      const { maxHeight, scrollPaddingBottom } = getComputedStyle(el);
      const most = parseFloat(maxHeight) || Infinity;
      el.toggleAttribute("data-over", now.length * pitch - gap > most + 1);
      const added = fresh.current === undefined ? -1 : now.indexOf(fresh.current);
      if (added === now.length - 1) el.scrollTop = el.scrollHeight;
      else if (added >= 0) {
        // A steer stands ahead of the follow-ups: its row by its number, as rows still glide.
        const pad = parseFloat(scrollPaddingBottom) || 0;
        const least = (added + 1) * pitch + pad - el.clientHeight;
        el.scrollTop = Math.min(Math.max(el.scrollTop, least), Math.max(0, added * pitch - pad));
      }
      fresh.current = undefined;
    });
    // The first row too, for another text size: a list that scrolls keeps its height then.
    size.observe(el);
    size.observe(first);
    return () => size.disconnect();
  }, [all]);
  return (
    <div ref={glide} className="mb-2">
      {/* Where every row fits it cuts none: a row that glides to its place may be outside it. The
          scroll padding keeps a button reached by Tab, and its focus ring, clear of the fade. The browser
          scrolls whole pixels: one to spare under the last row, or its lower edge is cut. */}
      <div
        ref={list}
        style={{ maxHeight: MOST }}
        className="@container/queued relative data-over:pb-px data-over:scroll-py-4 data-over:overflow-y-auto data-over:overscroll-contain data-over:scroll-fade-y data-over:[--scroll-fade-size:--spacing(2)]"
      >
        {children}
      </div>
    </div>
  );
}

/** The steers waiting to go out, one row each; nothing when none waits. */
export function QueuedSteering({
  items,
  onInterrupt,
  onRecall,
  disabled = false,
}: { items: readonly PendingSteeringInfo[] } & QueuedSteeringActions) {
  return (
    <QueuedList label={S.chat.steerQueuedList}>
      {items.map((p) => {
        const { line, written } = steerText(p.text);
        return (
          <MotionItem key={p.id} render={<li />}>
            <QueuedMessageLine
              status={S.chat.steerQueued}
              text={line}
              meta={attachmentCounts(p)}
              disabled={disabled}
              {...(written.trim() !== "" ? { copyText: written } : {})}
              {...(onInterrupt ? { onInterrupt: () => onInterrupt(p.id) } : {})}
              {...(onRecall ? { onRecall: () => onRecall(p.id) } : {})}
            />
          </MotionItem>
        );
      })}
    </QueuedList>
  );
}
