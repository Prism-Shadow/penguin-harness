/**
 * RunEventBus bounded terminal retention:
 * - With maxTerminalRuns = 2, completing three runs evicts the oldest terminal run from both the
 *   terminal set and its history.
 * - Subscribing to the evicted run without initialEvents replays nothing and does not immediately
 *   close, while a retained completed run still replays its events and closes.
 */
import { describe, expect, it } from "vitest";
import { RunEventBus, type RunEventRecord } from "../src/experiments/events.js";

const TS = "2026-11-30T00:00:00.000Z";

describe("RunEventBus terminal retention", () => {
  it("evicts the oldest completed run beyond maxTerminalRuns and keeps retained runs replayable", () => {
    const bus = new RunEventBus({ maxTerminalRuns: 2 });
    for (const runId of ["run-1", "run-2", "run-3"]) {
      bus.emit(runId, "run.started", { run_id: runId }, TS);
      bus.complete(runId);
    }

    // The oldest terminal run was evicted: nothing replays and the subscription stays open.
    const evictedEvents: RunEventRecord[] = [];
    let evictedClosed = false;
    bus.subscribe({
      runId: "run-1",
      onEvent: (ev) => evictedEvents.push(ev),
      onClose: () => {
        evictedClosed = true;
      },
    });
    expect(evictedEvents).toEqual([]);
    expect(evictedClosed).toBe(false);

    // A retained completed run still replays its events and closes immediately.
    const retainedEvents: RunEventRecord[] = [];
    let retainedClosed = false;
    bus.subscribe({
      runId: "run-2",
      onEvent: (ev) => retainedEvents.push(ev),
      onClose: () => {
        retainedClosed = true;
      },
    });
    expect(retainedEvents.map((ev) => ev.event)).toEqual(["run.started"]);
    expect(retainedClosed).toBe(true);
  });

  it("does not retain history for a terminal replay seeded from the caller's copy", () => {
    const bus = new RunEventBus({ maxTerminalRuns: 1 });
    bus.emit("other", "run.started", { run_id: "other" }, TS);
    bus.complete("other");

    const replay: RunEventRecord[] = [];
    let replayedClosed = false;
    bus.subscribe({
      runId: "evicted",
      initialEvents: [{ seq: 1, event: "run.completed", ts: TS, data: {} }],
      alreadyTerminal: true,
      onEvent: (ev) => replay.push(ev),
      onClose: () => {
        replayedClosed = true;
      },
    });
    expect(replay.map((ev) => ev.event)).toEqual(["run.completed"]);
    expect(replayedClosed).toBe(true);

    // Had the replay seeded the bus history, this subscription would replay it and close.
    const later: RunEventRecord[] = [];
    let laterClosed = false;
    bus.subscribe({
      runId: "evicted",
      onEvent: (ev) => later.push(ev),
      onClose: () => {
        laterClosed = true;
      },
    });
    expect(later).toEqual([]);
    expect(laterClosed).toBe(false);
  });
});
