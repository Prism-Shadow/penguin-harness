/**
 * A transcript read again stands where the one on screen stood: every item it shares with that one
 * takes its id over. The view names its rows by these ids, so the rows stay the elements they were,
 * with what was unfolded in them, and the reader's place can be found among them.
 *
 * Items are the same when their records are: the tool call's id, or the time the item bears. Between
 * two such items, a run of the same kinds in both is the same too (a thinking block bears no time
 * of its own). What the transcript on screen did not have gets ids in between, so the ids still
 * rise from the first item to the last: a model tells its newest Task's items by that. A message
 * that took the place of its queued row keeps that mark, or its row would make an entrance now.
 */
import type { ChatItem, StreamModel } from "./stream-model";

interface Items {
  items: readonly ChatItem[];
  subagents: ReadonlyMap<string, StreamModel>;
}

/** What names the record of an item in any reading of the Trace; undefined: nothing does. */
function recordOf(item: ChatItem): string | undefined {
  switch (item.kind) {
    case "tool_call":
      return `call ${item.toolCallId}`;
    case "subagent":
      return `child ${item.sessionId}`;
    case "compaction":
    case "mcp_connect":
      return item.beginTsMs === undefined ? undefined : `${item.kind} ${item.beginTsMs}`;
    case "model_change":
      return item.tsMs === undefined ? undefined : `${item.kind} ${item.tsMs}`;
    case "thinking":
    case "abort":
    case "missing_part":
      return undefined;
    default:
      return item.atMs === undefined ? undefined : `${item.kind} ${item.atMs}`;
  }
}

/** The names of all items, the second and later of the same name told apart by their order. */
function recordsOf(items: readonly ChatItem[]): (string | undefined)[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const record = recordOf(item);
    if (record === undefined) return undefined;
    const nth = seen.get(record) ?? 0;
    seen.set(record, nth + 1);
    return `${record} ${nth}`;
  });
}

function carryItems(shown: readonly ChatItem[], fresh: readonly ChatItem[]): void {
  const at = new Map(recordsOf(shown).flatMap((record, i) => (record ? [[record, i]] : [])));
  /** Pairs of the same item, in the order of both. */
  const same: [shown: number, fresh: number][] = [];
  recordsOf(fresh).forEach((record, i) => {
    const there = record === undefined ? undefined : at.get(record);
    if (there !== undefined && there > (same.at(-1)?.[0] ?? -1)) same.push([there, i]);
  });
  if (same.length === 0) return;
  const ids = shown.map((item) => item.id);
  const lowest = ids.reduce((a, b) => Math.min(a, b));
  const highest = ids.reduce((a, b) => Math.max(a, b));
  const taken = new Set(ids);
  /** Ids for `count` items after `from` and before `to`; undefined: no known item on that side. */
  const between = (from: number | undefined, to: number | undefined, count: number): number[] =>
    Array.from({ length: count }, (_, i) => {
      if (from === undefined) return Math.ceil(lowest) - count + i;
      if (to === undefined) return Math.floor(highest) + 1 + i;
      let id = from + ((to - from) * (i + 1)) / (count + 1);
      while (taken.has(id)) id = (from + id) / 2;
      taken.add(id);
      return id;
    });
  let [s, f] = [0, 0];
  for (const [nextS, nextF] of [...same, [shown.length, fresh.length] as const]) {
    const were = shown.slice(s, nextS);
    const are = fresh.slice(f, nextF);
    const alike = were.length === are.length && were.every((w, i) => w.kind === are[i]!.kind);
    const given = alike ? ids.slice(s, nextS) : between(ids[s - 1], ids[nextS], are.length);
    are.forEach((item, i) => {
      item.id = given[i]!;
    });
    if (nextF < fresh.length) {
      const [was, is] = [shown[nextS]!, fresh[nextF]!];
      is.id = ids[nextS]!;
      if ("replacesPending" in was && is.kind === was.kind) {
        Object.assign(is, { replacesPending: was.replacesPending });
      }
    }
    [s, f] = [nextS + 1, nextF + 1];
  }
}

/**
 * Gives the items of `fresh` the ids they have in `shown`, those of every subagent included.
 * `live` is the model `fresh` ends in, which goes on numbering after them.
 */
export function carryIds(shown: Items, fresh: Items, live: StreamModel): void {
  /** The first item numbered from `id` on: its id changes, the item does not. */
  const from = (id: number) =>
    live.items.reduce<ChatItem | undefined>(
      (first, item) => (item.id >= id && !(first && first.id < item.id) ? item : first),
      undefined,
    );
  const task = from(live.taskFirstItemId);
  const reply = from(live.replyFirstItemId);
  const open = live.openRequestFirstItemId === null ? null : from(live.openRequestFirstItemId);
  carryItems(shown.items, fresh.items);
  const last = live.items.reduce(
    (max, item) => Math.max(max, item.id),
    fresh.items.at(-1)?.id ?? 0,
  );
  live.nextItemId = Math.floor(last) + 1;
  live.taskFirstItemId = task?.id ?? live.nextItemId;
  live.replyFirstItemId = reply?.id ?? live.nextItemId;
  live.openRequestFirstItemId = open === null ? null : (open?.id ?? live.nextItemId);
  for (const [sessionId, child] of fresh.subagents) {
    const before = shown.subagents.get(sessionId);
    if (before !== undefined && before !== child) carryIds(before, child, child);
  }
}
