/**
 * What came of a message the person sent (later-results.ts), as a report's undo button looks its
 * own words up.
 *
 * - Given the message and tools after it, their outputs are its results, up to the person's next
 *   message; what the harness feeds in between belongs to the turn.
 * - Given only other messages, or an output still arriving, there is nothing.
 * - Given a transcript that grows, whoever subscribed is told and reads the new result.
 */
import { describe, expect, it, vi } from "vitest";
import {
  createLaterResults,
  resultsAfter,
} from "@prismshadow/penguin-library-session/web/chat/later-results";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

let nextId = 0;
const user = (text: string): ChatItem => ({ kind: "user_text", id: nextId++, text });
const harness = (text: string): ChatItem => ({
  kind: "user_text",
  id: nextId++,
  text,
  sender: "harness",
});
const tool = (output: string, outputComplete = true): ChatItem => ({
  kind: "tool_call",
  id: nextId++,
  toolCallId: `call-${nextId}`,
  name: "exec_command",
  argumentsText: "{}",
  callStreaming: false,
  callComplete: true,
  output,
  outputStreaming: !outputComplete,
  outputComplete,
});

const UNDO = "Undo this upgrade (v1 → v2, run-1)";

describe("what came of a message", () => {
  it("is what its turn's tools returned, up to the person's next message", () => {
    const items = [
      user("Do it"),
      tool("before"),
      user(`${UNDO}, please`),
      harness("Run the script"),
      tool("Undone: back at version 1"),
      user("Thanks"),
      tool("after"),
    ];
    expect(resultsAfter(items, UNDO)).toBe("Undone: back at version 1");
  });

  it("is nothing while it was not sent, or its output still arrives", () => {
    expect(resultsAfter([user("Do it"), tool("done")], UNDO)).toBeUndefined();
    expect(resultsAfter([user(UNDO), tool("Und", false)], UNDO)).toBeUndefined();
  });

  it("reaches a block that is already drawn", () => {
    const later = createLaterResults();
    const changed = vi.fn();
    const stop = later.subscribe(changed);
    later.update([user(UNDO), tool("Undone")]);
    expect(changed).toHaveBeenCalledOnce();
    expect(later.resultOf(UNDO)).toBe("Undone");
    stop();
    later.update([]);
    expect(changed).toHaveBeenCalledOnce();
  });
});
