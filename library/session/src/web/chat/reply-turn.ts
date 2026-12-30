/**
 * What each reply's turn held before it that the model did not write (`ReplyTurnInput`), for the
 * language that draws the reply's blocks: the harness's messages and the outputs of tools, which
 * tell what the model was given from what it says.
 *
 * A turn begins at every message that starts a Task, the harness's own included. History windows
 * are cut there too, so a reply is on the page together with its turn, and what is shown of it
 * does not change when an older window is loaded.
 *
 * Kept free of React (test/reply-turn.test.ts); the transcript hands the result out in MessageItems.
 */
import type { ReplyTurnInput } from "@prismshadow/penguin-web-plugin";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import type { ElidedBodies } from "./use-session-stream";

export type ReplyTurns = ReadonlyMap<number, readonly ReplyTurnInput[]>;

const same = (a: ReplyTurnInput, b: ReplyTurnInput): boolean =>
  a.kind === "harness"
    ? b.kind === "harness" && a.text === b.text
    : b.kind === "tool" &&
      a.output === b.output &&
      a.arguments === b.arguments &&
      a.name === b.name &&
      (a.rest === undefined) === (b.rest === undefined);

/**
 * The turn so far, by the id of each reply and of the stats row that copies and reads replies out.
 * An entry in which nothing changed keeps its array from `previous`.
 */
export function replyTurns(
  previous: ReplyTurns,
  items: readonly ChatItem[],
  bodies?: ElidedBodies,
): ReplyTurns {
  const out = new Map<number, readonly ReplyTurnInput[]>();
  let turn: readonly ReplyTurnInput[] = [];
  for (const item of items) {
    if (item.kind === "user_text") {
      turn = item.sender === "harness" ? [{ kind: "harness", text: item.text }] : [];
    } else if (item.kind === "user_image") {
      turn = [];
    } else if (item.kind === "tool_call" && item.outputComplete) {
      const partly = item.elidedOutput !== undefined && (item.bodyLoad?.error ?? null) === null;
      turn = [
        ...turn,
        {
          kind: "tool",
          name: item.name,
          arguments: item.argumentsText,
          output: item.output,
          ...(partly && bodies !== undefined ? { rest: () => bodies.load(item) } : {}),
        },
      ];
    } else if (item.kind === "assistant_text" || item.kind === "task_stats") {
      const kept = previous.get(item.id);
      const held = turn;
      if (kept?.length === held.length && kept.every((input, i) => same(input, held[i]!))) {
        turn = kept;
      }
      out.set(item.id, turn);
    }
  }
  return out;
}
