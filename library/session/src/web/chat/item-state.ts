/**
 * What an item says right now, as a value a memo can compare. The stream changes its items in
 * place, so by the time a memo looks both of its sides are the new item: a row takes this copy too,
 * which stays the same object while no field has changed.
 */
import { windowOfItem } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

/**
 * The id a turn or a work group goes by, as long as it is on screen. A window can begin in the middle
 * of one, and the next that joins above brings its beginning: it keeps the id it had until then, the
 * first of its newest window. Under another it would be mounted anew, under the reader's eyes.
 */
export function lastingId(items: readonly ChatItem[]): number {
  const newest = windowOfItem(items[items.length - 1]!.id);
  return items.find(({ id }) => windowOfItem(id) === newest)!.id;
}

const states = new WeakMap<ChatItem, ChatItem>();

/** Holds something that changes without a field of the item changing: a child's stream, a clock. */
function changesInside(item: ChatItem): boolean {
  switch (item.kind) {
    case "assistant_text":
      return item.streaming;
    case "thinking":
      return item.streaming || item.bodyLoad !== undefined;
    case "tool_call":
      return (
        !item.outputComplete ||
        item.bodyLoad !== undefined ||
        item.subagent !== undefined ||
        item.subagentSessionId !== undefined ||
        item.subagentPointer !== undefined
      );
    case "subagent":
    case "reconnect":
    case "compaction":
      return true;
    case "mcp_connect":
      return item.running;
    default:
      return false;
  }
}

function sameFields(a: ChatItem, b: ChatItem): boolean {
  const one = a as unknown as Record<string, unknown>;
  const other = b as unknown as Record<string, unknown>;
  const keys = Object.keys(one);
  return (
    keys.length === Object.keys(other).length &&
    keys.every((key) => key in other && Object.is(one[key], other[key]))
  );
}

/** The item's state: the same object as last time when the item says the same, else a new one. */
export function itemState(item: ChatItem): ChatItem {
  const last = states.get(item);
  if (last !== undefined && !changesInside(item) && sameFields(last, item)) return last;
  const now = { ...item };
  states.set(item, now);
  return now;
}

/** Whether two lists hold the same values in the same order. */
export function sameList(
  a: readonly unknown[] | undefined,
  b: readonly unknown[] | undefined,
): boolean {
  return (
    a === b ||
    (a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => v === b[i]))
  );
}
