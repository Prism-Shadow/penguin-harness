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

/** What a row's text cannot show: its images and files, counted. */
function attachmentCounts(p: { images: number; files: number }): string {
  const parts: string[] = [];
  if (p.images > 0) parts.push(S.chat.imagesInMessage(p.images));
  if (p.files > 0) parts.push(S.chat.filesInMessage(p.files));
  return parts.join(" · ");
}

/** One-line summary of a queued follow-up: its text, then image/file counts for what the text cannot show. */
export function queuedSummary(p: { text: string; images: number; files: number }): string {
  return [oneLine(p.text), attachmentCounts(p)].filter((part) => part !== "").join(" · ");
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
  /** A word ahead of the line (a steer's 「排队中」). */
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
        <ItemDescription className="flex min-w-0 items-baseline gap-1.5">
          {status !== undefined && <span className="shrink-0 font-medium">{status}</span>}
          <span className="min-w-0 truncate">{text}</span>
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

/**
 * The most of a queue that shows: whole rows up to three tenths of the room, four at the most, and
 * the half of one more, which says that there are others. `--row` is a row and the gap under it.
 */
const MOST =
  "calc(clamp(var(--row), round(down, 30cqh, var(--row)), var(--row) * 4) + var(--row) * 0.45)";

/**
 * The rows of one queue. A row more or less, and it glides to its new height with the transcript.
 * Past its greatest height it scrolls: a queue of sixteen would push the message box out of the
 * window. The row that was just queued is in view.
 */
export function QueuedRows({
  items,
  label,
  children,
}: {
  items: readonly { id: string }[];
  label?: string;
  children: ReactNode;
}) {
  const glide = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const count = items.length;
  const last = items.at(-1)?.id;
  const seen = useRef<string | undefined>(undefined);
  useSwapAnimation(glide, items.map((item) => item.id).join(), { height: true, fade: false });
  // Once the glide holds the height there was: a layout read before that, with a row less, would move
  // the transcript off its end. By the number of rows: what the list says of its content has the rows
  // in it that are still on their way out or to another place.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const look = () => {
      const row = el.firstElementChild?.getBoundingClientRect().height ?? 0;
      if (row === 0) return;
      const { rowGap } = getComputedStyle(el);
      const gap = parseFloat(rowGap) || 0;
      el.style.setProperty("--row", `${row + gap}px`);
      const most = parseFloat(getComputedStyle(el).maxHeight) || Infinity;
      el.toggleAttribute("data-over", count * (row + gap) - gap > most + 1);
    };
    look();
    if (seen.current !== last) el.scrollTop = el.scrollHeight;
    seen.current = last;
    const stopFade = watchScrollFade(el, "y");
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    // The first row too, for another text size: a list that scrolls keeps its height then.
    for (const box of [el, el.firstElementChild]) if (box) size?.observe(box);
    return () => {
      stopFade();
      size?.disconnect();
    };
  }, [count, last]);
  return (
    <div ref={glide} className="mb-2">
      {/* Where every row fits it cuts none: a row that glides to its place may be outside it. */}
      <ul
        ref={list}
        aria-label={label}
        style={{ maxHeight: MOST }}
        className="relative flex flex-col gap-1 *:shrink-0 data-over:overflow-y-auto data-over:overscroll-contain data-over:scroll-fade-y data-over:[--scroll-fade-size:--spacing(4)]"
      >
        <MotionList>{children}</MotionList>
      </ul>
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
  if (items.length === 0) return null;
  return (
    <QueuedRows items={items} label={S.chat.steerQueuedList}>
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
    </QueuedRows>
  );
}
