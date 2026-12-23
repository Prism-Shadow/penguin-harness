/**
 * How the Session that sent a round to a Session on another runtime learns its end.
 *
 * - Given a round that runs to its end, the end carries its own last answer: neither the summary
 *   of a compaction in it nor what a subagent of its own said.
 * - Given a prompt that waits in the Session's queue, the round before it is not its own; it ends
 *   with the round its prompt starts, or, when a person takes the prompt back, as stopped.
 * - Given a run that failed, ran out of turns, or was stopped by a person, the end says which.
 * - Given that the sender itself stops the round, there is nothing to tell; a prompt of its that
 *   still waits is followed on.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  abortEvent,
  assistantText,
  compactionBegin,
  compactionEnd,
  partialText,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { Channel } from "@prismshadow/penguin-library-session/runtime/channel";
import { HostedRound } from "../src/hosted-round.js";

let channel: Channel;
let queue: string[];
let round: HostedRound;
const told = vi.fn();
beforeEach(() => {
  channel = new Channel();
  queue = [];
  told.mockReset();
  const what = { senderId: "sender", sessionId: "child", input: [] };
  round = new HostedRound(what, channel, () => queue.includes("ours"));
  void round.ended.then(told);
});
afterEach(() => expect(channel.subscriberCount).toBe(0));

const publish = (...records: AmspRecord[]) => records.forEach((record) => channel.publish(record));
const rest = () => channel.publish({ type: "task_state", state: "idle" }, "server_event");
/** One Task and the rest after it. */
const task = (...records: AmspRecord[]) => {
  publish(taskBegin(), requestBegin(), ...records, taskEnd());
  rest();
};
const answers = (text: string) => [assistantText(text), requestEnd("completed")];

it("tells the round's own last answer", async () => {
  round.sent(true);
  const span = { reason: "context", mode: "summarize", context: 1, turns: 1 } as const;
  task(
    partialText("delta", "Loo"),
    ...answers("Looking."),
    withOrigin(assistantText("From below."), "grandchild"),
    requestBegin(),
    ...answers("Found it."),
    compactionBegin(span),
    assistantText("The summary."),
    compactionEnd({ ...span, status: "completed" }),
  );
  expect(await round.ended).toEqual({ status: "completed", detail: "", text: "Found it." });
});

it("waits for the round of its own prompt while another one is before it", async () => {
  queue.push("theirs", "ours");
  round.sent(true);
  task(...answers("Theirs."));
  queue.shift();
  task(...answers("Theirs too."));
  expect(round.open).toBe(true);
  queue.shift();
  task(...answers("Ours."));
  expect(await round.ended).toMatchObject({ status: "completed", text: "Ours." });
});

it("is stopped when its prompt is taken back out of the queue", async () => {
  queue.push("ours");
  round.sent(true);
  queue.shift();
  round.takenBack();
  rest();
  expect(await round.ended).toEqual({ status: "stopped", detail: "", text: "" });
});

it.each([
  ["a person stopped it", [abortEvent()], "stopped", ""],
  ["it ran out of turns", [abortEvent("max_turns", "50 turns")], "failed", "max_turns — 50 turns"],
  [
    "the model could not be reached",
    [requestEnd("fatal", { errorCode: "network", errorMessage: "No such host." })],
    "failed",
    "No such host.",
  ],
  ["it gave no answer", [requestEnd("completed")], "completed", "without a text answer"],
])("says that %s", async (_, records, status, detail) => {
  round.sent(true);
  task(...(records as AmspRecord[]));
  const end = await round.ended;
  expect(end).toMatchObject({ status, text: "" });
  expect(end!.detail).toContain(detail);
});

it("says that it failed when the Session came to rest without a word", async () => {
  publish(taskBegin(), requestBegin());
  round.sent(false);
  expect(await round.ended).toMatchObject({ status: "failed" });
});

it("tells nothing about a round its sender stopped", async () => {
  round.sent(true);
  publish(taskBegin(), requestBegin());
  round.stopping();
  expect(await round.ended).toBeNull();
});

it("goes on with a prompt that still waits when its sender stops the round before it", async () => {
  queue.push("ours");
  round.sent(true);
  round.stopping();
  task(abortEvent());
  queue.shift();
  task(...answers("Ours."));
  expect(await round.ended).toMatchObject({ status: "completed", text: "Ours." });
});
