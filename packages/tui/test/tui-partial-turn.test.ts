/**
 * Regression test for settling a turn whose assistant stream stopped (`partial_text` start -> stop)
 * and ended with `task_end` without a completed `assistant_text` record.
 */
import {
  assistantText,
  partialText,
  taskBegin,
  taskEnd,
  userText,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { describe, expect, it } from "vitest";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { getTuiCopy } from "../src/copy.js";
import { projectTranscriptItems } from "../src/projection.js";

function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

function isoAt(baseMs: number, offsetSec: number): string {
  return new Date(baseMs + offsetSec * 1000).toISOString();
}

describe("Transcript partial-only turn settlement", () => {
  it("does not stamp a turn duration when partial_text stops and task_end arrives without completed assistant text (live and replay)", () => {
    const base = Date.parse("2026-12-14T09:30:00.000Z");
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    const incompleteRecords: AmspRecord[] = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Summarize logs")),
      at(isoAt(base, 20), partialText("start", "Stopped stream without completed text")),
      at(isoAt(base, 20), partialText("stop")),
      at(isoAt(base, 20), taskEnd()),
    ];

    const live = new Transcript();
    live.onTaskState({ type: "task_state", state: "running" });
    live.handleMany(incompleteRecords);
    live.onTaskState({ type: "task_state", state: "idle" });
    live.endTask(20_000);
    expect(live.activeTurnStartedAtMs).toBeNull();
    const liveAssistant = live.entries.find((e) => e.kind === "assistant_text");
    expect(liveAssistant?.kind === "assistant_text" ? liveAssistant.turnDurationMs : null).toBe(
      undefined,
    );
    expect(
      projectTranscriptItems(live.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const replay = new Transcript();
    replay.loadHistory(incompleteRecords);
    expect(replay.activeTurnStartedAtMs).toBeNull();
    const replayAssistant = replay.entries.find((e) => e.kind === "assistant_text");
    expect(replayAssistant?.kind === "assistant_text" ? replayAssistant.turnDurationMs : null).toBe(
      undefined,
    );
    expect(
      projectTranscriptItems(replay.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // Control: when completed assistant_text converges pendingText before task_end, both settle.
    const completedRecords: AmspRecord[] = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Summarize logs")),
      at(isoAt(base, 20), partialText("start", "Completed summary.")),
      at(isoAt(base, 20), partialText("stop")),
      at(isoAt(base, 20), assistantText("Completed summary.")),
      at(isoAt(base, 20), taskEnd()),
    ];

    const completedLive = new Transcript();
    completedLive.onTaskState({ type: "task_state", state: "running" });
    completedLive.handleMany(completedRecords);
    completedLive.onTaskState({ type: "task_state", state: "idle" });
    completedLive.endTask(20_000);
    expect(
      projectTranscriptItems(completedLive.entries, [], t, copy)
        .filter((i) => i.kind === "notice" && i.id.startsWith("turn-duration-"))
        .map((i) => (i.kind === "notice" ? i.text : "")),
    ).toEqual(["── Worked for 20s ──"]);

    const completedReplay = new Transcript();
    completedReplay.loadHistory(completedRecords);
    expect(
      projectTranscriptItems(completedReplay.entries, [], t, copy)
        .filter((i) => i.kind === "notice" && i.id.startsWith("turn-duration-"))
        .map((i) => (i.kind === "notice" ? i.text : "")),
    ).toEqual(["── Worked for 20s ──"]);
  });
});
