/**
 * How a subagent's latest round ended, by its own Trace (subagent-outcome.ts): the facts a
 * completion report rebuilt after a restart carries.
 *
 * - Given a round that closed after an answer, it completed and carries that answer and its prompt.
 * - Given a round that closed with a user's abort, it is reported interrupted (stop or restart, the
 *   Trace cannot tell), says undelivered input was dropped and how to continue.
 * - Given a round a server shutdown aborted, the report says the server restarted.
 * - Given a round whose `task_begin` never closed (the process died), it is reported interrupted.
 * - Given a round whose last request failed for good, it failed with that cause.
 * - Only the latest round counts: an earlier round's answer and abort do not leak into it.
 * - Given no records at all, it is reported interrupted.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  requestEnd,
  taskBegin,
  taskEnd,
  userText,
} from "@prismshadow/penguin-core";
import { lastRoundOutcome } from "../src/subagent-outcome.js";

describe("a subagent's latest round, read from its Trace", () => {
  it("completed with its answer when the round closed normally", () => {
    const outcome = lastRoundOutcome([
      taskBegin(),
      userText("Count the files", "parent_agent"),
      requestEnd("completed"),
      assistantText("There are 12 files."),
      taskEnd(),
    ]);
    expect(outcome).toEqual({
      status: "completed",
      prompt: "Count the files",
      lastText: "There are 12 files.",
      detail: "",
    });
  });

  it("is interrupted when the round ended in an abort", () => {
    const outcome = lastRoundOutcome([
      taskBegin(),
      userText("Run the suite", "parent_agent"),
      assistantText("Starting."),
      abortEvent("user_abort"),
      taskEnd(),
    ]);
    expect(outcome.status).toBe("failed");
    expect(outcome.lastText).toBe("Starting.");
    expect(outcome.detail).toContain("interrupted (user_abort)");
    expect(outcome.detail).toContain("not delivered");
    expect(outcome.detail).toContain("input_subagent");
  });

  it("says the server restarted when a shutdown aborted the round", () => {
    const outcome = lastRoundOutcome([
      taskBegin(),
      userText("Run the suite", "parent_agent"),
      abortEvent("server_shutdown"),
      taskEnd(),
    ]);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("the server restarted before it finished");
    expect(outcome.detail).not.toContain("it was stopped");
    expect(outcome.detail).toContain("input_subagent");
  });

  it("is interrupted when the round never closed", () => {
    const outcome = lastRoundOutcome([taskBegin(), userText("Run the suite", "parent_agent")]);
    expect(outcome.status).toBe("failed");
    expect(outcome.prompt).toBe("Run the suite");
    expect(outcome.detail).toContain("did not finish");
  });

  it("failed with the cause of a request that failed for good", () => {
    const outcome = lastRoundOutcome([
      taskBegin(),
      userText("Summarize", "parent_agent"),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "key revoked" }),
      taskEnd(),
    ]);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toBe("[subagent failed: auth — key revoked]");
  });

  it("reads only the latest round", () => {
    const outcome = lastRoundOutcome([
      taskBegin(),
      userText("First", "parent_agent"),
      assistantText("First answer"),
      abortEvent("user_abort"),
      taskEnd(),
      taskBegin(),
      userText("Second", "parent_agent"),
      requestEnd("completed"),
      taskEnd(),
    ]);
    expect(outcome).toEqual({
      status: "completed",
      prompt: "Second",
      lastText: "",
      detail: "[subagent finished without a text answer]",
    });
  });

  it("is interrupted when nothing of the run was recorded", () => {
    expect(lastRoundOutcome([]).status).toBe("failed");
  });
});
