/**
 * The messages of a conversation as rows: a person's message, or a turn with everything the Agent did
 * for it. Steps in a row are one work group, and a message's images stand in the message.
 */
import { createContext, useContext, useLayoutEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { A2uiActionsProvider, windowOfItem } from "@prismshadow/penguin-web/internal";
import type { A2uiActions, ChatItem } from "@prismshadow/penguin-web/internal";
import { readOnlyActions } from "./a2ui-answered";
import { interactiveReplyIndex } from "./a2ui-reply";
import { lastingId } from "./item-state";
import { MessageItem } from "./message-item";
import { runEnd } from "./run-end";
import { stoppedTurnMessage } from "./stopped-turn";
import type { StreamRenderContext } from "./stream-context";
import { TranscriptRows } from "./transcript-rows";
import type { RowsView, TranscriptRow } from "./transcript-rows";
import { parseUserMessageBody } from "./user-message-body";
import { SessionWorkGroup, isWorkItem } from "./work-group";

/** The rows of the main transcript as they stand in the list. */
interface RowKeys {
  rows: ReadonlyMap<string, number>;
  /** The turns that have their footer. */
  feet: ReadonlySet<string>;
  last: string | null;
}
export const NO_ROWS: RowKeys = { rows: new Map(), feet: new Set(), last: null };

/** What the main transcript gives its rows; a subagent's rows have none of it. */
export const MainRowsContext = createContext<{
  view: RowsView;
  /** Refs that have a new row, or the footer of a turn that is there already, rise in. */
  enter: { row: (el: HTMLElement | null) => void; foot: (el: HTMLElement | null) => void };
  /** The rows being committed, and those of the commit before. */
  keys: RefObject<{ now: RowKeys; shown: RowKeys }>;
} | null>(null);

/** Whether image items right behind this one belong to the same message. */
function takesImages(item: ChatItem): boolean {
  if (item.kind === "user_image") return true;
  if (item.kind !== "user_text" || item.sender === "harness") return false;
  const body = parseUserMessageBody(item.text);
  return body !== null && body.backgroundDone !== true;
}

type Segment = { items: ChatItem[]; images?: string[]; isWork: boolean };

function segmentsOf(items: readonly ChatItem[]): Segment[] {
  const segments: Segment[] = [];
  for (const item of items) {
    const prev = segments[segments.length - 1];
    if (isWorkItem(item)) {
      if (prev?.isWork) prev.items.push(item);
      else segments.push({ items: [item], isWork: true });
    } else if (item.kind === "user_image" && prev && !prev.isWork && takesImages(prev.items[0]!))
      (prev.images ??= []).push(item.imageUrl);
    else segments.push({ items: [item], isWork: false });
  }
  return segments;
}

interface Block {
  key: string;
  kind: "prompt" | "steer" | "turn";
  /** Its segments, by their place among all of them. */
  from: number;
  to: number;
}

/** The turn's own `lastingId`, without a list of all it holds. */
function turnId(segments: readonly Segment[], { from, to }: Block): number {
  const windowAtEnd = ({ items }: Segment) => windowOfItem(items[items.length - 1]!.id);
  const newest = windowAtEnd(segments[to - 1]!);
  let at = from;
  while (windowAtEnd(segments[at]!) !== newest) at += 1;
  return lastingId(segments[at]!.items);
}

/**
 * A turn is one element from its first segment on, and ends with its stats: they show as anything
 * in the turn is hovered, and what the reader has opened in it stays open as it ends. A message sent
 * into a running turn splits it in two.
 */
function blocksOf(segments: readonly Segment[]): Block[] {
  const blocks: Block[] = [];
  let turn: Block | null = null;
  segments.forEach(({ items: [item] }, i) => {
    const { kind, id } = item!;
    if (kind === "user_text" || kind === "user_image" || kind === "user_steering") {
      turn = null;
      const isSteer = kind === "user_steering";
      const key = `${isSteer ? "steer" : "anchor"}-${id}`;
      blocks.push({ key, kind: isSteer ? "steer" : "prompt", from: i, to: i + 1 });
      return;
    }
    if (turn === null) blocks.push((turn = { key: "", kind: "turn", from: i, to: i }));
    turn.to = i + 1;
    if (kind === "task_stats") turn = null;
  });
  for (const block of blocks)
    if (block.kind === "turn") block.key = `turn-${turnId(segments, block)}`;
  return blocks;
}

/** Whether the rows of `items` have one with this key. */
export const hasRow = (items: readonly ChatItem[], key: string): boolean =>
  blocksOf(segmentsOf(items)).some((block) => block.key === key);

/** About how high a segment is, and how much text: what a row is taken for until it is measured. */
function estimate({ items, images, isWork }: Segment): { height: number; chars: number } {
  const item = items[0]!;
  if (isWork) return { height: 52, chars: 120 };
  if (item.kind === "user_image") return { height: 200, chars: 40 };
  if (item.kind === "assistant_text") {
    const chars = item.text.length;
    const breaks = item.text.match(/\n/g)?.length ?? 0;
    const fences = (item.text.match(/```/g)?.length ?? 0) >> 1;
    const lines = Math.max(breaks + 1, Math.ceil(chars / 72));
    return { height: Math.min(2800, 48 + lines * 24 + fences * 64), chars };
  }
  if (item.kind === "user_text" || item.kind === "user_steering") {
    const chars = item.text.length;
    const lines = Math.max(1, Math.ceil(chars / 68));
    return { height: Math.min(800, 56 + lines * 22 + (images?.length ?? 0) * 160), chars };
  }
  return { height: 48, chars: 60 };
}

/** The work group before a stop marker says already that the run was stopped. */
const saysStopped = (segment: Segment | undefined): boolean =>
  segment?.isWork === true &&
  segment.items.some((item) => "workOutcome" in item && item.workOutcome?.state === "stopped");

const NO_ACTIONS: ReadonlyMap<number, A2uiActions> = new Map();

/** The rows of `items`: of the main conversation, or of a subagent's, by the origin in `ctx`. */
export function MessageItems({ items, ctx }: { items: ChatItem[]; ctx: StreamRenderContext }) {
  const isMain = ctx.origin.length === 0;
  const main = useContext(MainRowsContext);
  const rows = isMain ? main : null;
  const segments = segmentsOf(items);

  // A form takes input only in the conversation's open question. Every reply has a provider all the
  // same, so that answering changes a value and not its place in the tree. The items are changed in
  // place, so this is worked out each time, and a reply keeps its value while its answer does.
  const live = ctx.a2uiActions;
  const liveReply =
    live !== undefined ? items[interactiveReplyIndex(items, ctx.origin)] : undefined;
  const kept = useRef(NO_ACTIONS);
  if (live !== undefined) kept.current = readOnlyActions(kept.current, items, live.lang);

  // The one line that may offer Retry, and Edit where it is a stop marker.
  const { at: tailAt, switchedTo } = runEnd(items, ctx.taskRunning);
  const tail = items[tailAt];
  const stopped = tail?.kind === "abort" ? stoppedTurnMessage(items, tailAt) : null;

  const draw = (segment: Segment, i: number): ReactNode => {
    const item = segment.items[0]!;
    if (segment.isWork)
      return (
        <SessionWorkGroup
          key={`wg-${lastingId(segment.items)}`}
          items={segment.items}
          ctx={ctx}
          isLast={i === segments.length - 1}
        />
      );
    if (item.kind === "assistant_text" && live !== undefined)
      return (
        <A2uiActionsProvider
          key={item.id}
          value={item === liveReply ? live : kept.current.get(item.id)!}
        >
          <MessageItem item={item} ctx={ctx} />
        </A2uiActionsProvider>
      );
    const isTail = item === tail;
    if (item.kind === "task_stats" && rows !== null)
      return (
        <div key={item.id} ref={rows.enter.foot}>
          <MessageItem item={item} ctx={ctx} last={isTail} />
        </div>
      );
    return (
      <MessageItem
        key={item.id}
        item={item}
        ctx={ctx}
        last={isTail}
        {...(isTail && stopped !== null ? { stopped } : {})}
        {...(item.kind === "abort" && saysStopped(segments[i - 1]) ? { told: true } : {})}
        {...(isTail && switchedTo !== undefined ? { switchedTo } : {})}
        {...(segment.images !== undefined ? { images: segment.images } : {})}
      />
    );
  };

  const feet = new Set<string>();
  const blocks = blocksOf(segments).map(({ key, kind, from, to }): TranscriptRow => {
    const own = segments.slice(from, to);
    const { id } = own[0]!.items[0]!;
    const last = own[own.length - 1]!.items[0]!;
    if (last.kind === "task_stats") feet.add(key);
    // A message that was drawn as waiting stands there already.
    const wasThere = "replacesPending" in last && last.replacesPending === true;
    return {
      key,
      ...(kind === "prompt" && isMain ? { anchorId: id } : {}),
      get estHeight() {
        return own.reduce((sum, segment) => sum + estimate(segment).height, 0);
      },
      get estChars() {
        return own.reduce((sum, segment) => sum + estimate(segment).chars, 0);
      },
      render: () =>
        kind !== "turn" && !isMain ? (
          draw(own[0]!, from)
        ) : (
          <div
            key={key}
            ref={wasThere ? undefined : rows?.enter.row}
            className={kind === "turn" ? "group" : undefined}
            data-outline-anchor={kind === "prompt" ? id : undefined}
            data-stream-block={isMain ? key : undefined}
          >
            {own.map((segment, i) => draw(segment, from + i))}
          </div>
        ),
    };
  });

  // Written for the refs of new rows, which a commit attaches before the effect: until then the rows
  // of the commit before are the ones on screen.
  if (rows !== null)
    rows.keys.current.now = {
      rows: new Map(blocks.map((block, i) => [block.key, i])),
      feet,
      last: blocks[blocks.length - 1]?.key ?? null,
    };
  useLayoutEffect(() => {
    if (rows !== null) rows.keys.current.shown = rows.keys.current.now;
  });

  if (rows !== null) return <TranscriptRows blocks={blocks} {...rows.view} />;
  return <>{blocks.map((block) => block.render())}</>;
}
