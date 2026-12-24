/**
 * What a parent's Trace says of its subagents, by the notes the harness writes.
 *
 * - Given a launch, a message or a call moved to the background, the note promises the completion;
 *   a plain poll's says only that the child runs.
 * - Given several of them, the parent waits since the first, and every later promise counts; a
 *   note that the child is done, or its report, ends the wait.
 * - Given the end of a round when a later message has started another, the parent waits for that
 *   one since then.
 */
import { describe, expect, it } from "vitest";
import { promisesOf, subagentNoteOfNotice, subagentNoteOfOutput } from "../src/subagent-notes.js";

const ID = "12ab34cd";
const launched = `[subagent running in background with subagent_id ${ID}; its completion will arrive as a user message — no need to poll.]`;
const promoted = `so far\n[subagent running with subagent_id ${ID}; it keeps running in the background and its completion will arrive on its own as a [background_task_done] user message — no need to poll.]`;
const messaged = `[steering message queued]\n[subagent still running with subagent_id ${ID}; its completion will arrive as a [background_task_done] user message — no need to poll]`;
const moved = `[moved to the background by the user with subagent_id ${ID}; leave it running unattended: its completion will arrive on its own as a [background_task_done] user message.]`;
const polled = `working on it\n[subagent still running with subagent_id ${ID}]`;
const overtaken = `done\n[subagent still running with subagent_id ${ID}; the round above has ended, and a later message has started another]`;
const ended = `done\n[subagent idle with subagent_id ${ID}; send a follow-up prompt to continue]`;
const report = `[background_task_done]\nkind: subagent\nid: ${ID}\nstatus: completed\n[/background_task_done]\n\ndone`;

/** The notes of these outputs and notices, dated 1, 2, 3 … */
const waits = (...texts: string[]) =>
  promisesOf(
    texts.map((text, i) => ({
      ...(subagentNoteOfNotice(text) ?? subagentNoteOfOutput(text))!,
      at: String(i + 1),
    })),
  );

describe("subagent notes", () => {
  it("tells a promise from a word that the child runs", () => {
    for (const text of [launched, promoted, messaged, moved])
      expect(subagentNoteOfOutput(text)).toEqual({ handle: ID, state: "running", promised: true });
    expect(subagentNoteOfOutput(polled)).toEqual({ handle: ID, state: "running" });
    expect(subagentNoteOfOutput(ended)).toEqual({ handle: ID, state: "done" });
    expect(subagentNoteOfNotice(report)).toEqual({ handle: ID, state: "done" });
  });

  it.each([
    ["a launch, polled", [launched, polled, polled], ["1"]],
    ["a launch, sent a message", [launched, polled, messaged], ["1", "3"]],
    ["a round nobody promised, polled", [polled, polled], ["1"]],
    ["a round that was reported", [launched, report], []],
    ["a round after one that was returned", [launched, ended, messaged], ["3"]],
    ["a round that overtook the one returned", [launched, messaged, overtaken], ["3"]],
    ["the same, its message heard of later", [launched, overtaken, messaged], ["2", "3"]],
  ])("the parent waits since: %s", (_case, texts, since) => {
    expect(waits(...texts)).toEqual(since);
  });
});
