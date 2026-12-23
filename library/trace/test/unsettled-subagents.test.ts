/**
 * What a parent whose runtime is gone is still owed about its subagents, read from the Traces
 * (TraceService.unsettledSubagents), where a subagent's round ended with a user's interruption:
 *
 * - Given that the parent's Task was open when a server shutdown cut it, then the round is owed as
 *   stopped by the user, in the words of a live report: servers that name their shutdown in the
 *   Trace do not record it as a user's stop.
 * - Given that this process recorded the interruption, the same.
 * - Given a Trace that may be from a server that recorded its shutdown as a user's stop, then the
 *   round is owed as interrupted, by a stop or a restart.
 * - Given that the parent's own model stopped the round, nothing is owed, also when its call came
 *   back before the round had ended.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  abortEvent,
  sessionMeta,
  subagentEvent,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { makeTempRoot, makeTraceHarness, removeTempRoot, writeTraceFile } from "./helpers.js";

const PROJECT = "proj";
const AGENT = "default_agent";
const PARENT = "session-2026-12-22-10-00-00-aaaa0001";
const CHILD = "session-2026-12-22-10-00-01-bbbb0002";
const HANDLE = "bbbb0002";

const at = <M extends AmspRecord>(record: M, time: string): M => ({
  ...record,
  timestamp: `2026-12-22T${time}.000Z`,
});
const meta = (sessionId: string): AmspRecord =>
  sessionMeta({
    session_id: sessionId,
    model_id: "m",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "",
    agent_state: `/root/${PROJECT}/${AGENT}/agent_state`,
    workspace: "/tmp/w",
    source: "user",
  });
const call = (name: string, output: string): AmspRecord[] => [
  toolCall({ name, arguments: "{}", toolCallId: name }),
  toolCallOutput({ toolCallId: name, status: "completed", output }),
];

describe("what a parent is owed about a subagent whose round a user interrupted", () => {
  let root: string;
  let harness: ReturnType<typeof makeTraceHarness>;

  beforeEach(async () => {
    root = await makeTempRoot();
    harness = makeTraceHarness(root);
  });
  afterEach(async () => {
    harness.close();
    await removeTempRoot(root);
  });

  /** The parent launched the child at 10:00:01 in a Task begun at 10:00:00; `rest` follows. */
  async function owed(interruption: AmspRecord, rest: AmspRecord[]) {
    const write = (id: string, records: AmspRecord[]) =>
      writeTraceFile(root, PROJECT, AGENT, "2026-12-22", id, 1, [meta(id), ...records]);
    await write(PARENT, [
      at(taskBegin(), "10:00:00"),
      userText("survey the logs"),
      at(subagentEvent(CHILD), "10:00:01"),
      ...call("run_subagent", `[subagent running in background with subagent_id ${HANDLE}; …]`),
      ...rest,
    ]);
    await write(CHILD, [
      at(taskBegin(), "10:00:01"),
      userText("survey", "parent_agent"),
      interruption,
      { ...taskEnd(), timestamp: interruption.timestamp },
    ]);
    return harness.service.unsettledSubagents({
      projectId: PROJECT,
      agentId: AGENT,
      sessionId: PARENT,
      createdAt: "2026-12-22T10:00:00.000Z",
    });
  }
  const stopped = at(abortEvent("user_abort"), "10:00:05");
  const closedBy = (code: "server_shutdown" | "user_abort") => [
    at(abortEvent(code), "10:00:09"),
    at(taskEnd(), "10:00:09"),
  ];
  const byTheUser = { handle: HANDLE, status: "stopped", detail: "stopped by the user" };
  const unclear = {
    handle: HANDLE,
    status: "failed",
    detail: expect.stringContaining("it was stopped, or the server restarted") as string,
  };

  it("was stopped by the user when a shutdown that names itself cut the parent's Task later", async () => {
    expect(await owed(stopped, closedBy("server_shutdown"))).toMatchObject([byTheUser]);
  });

  it("was stopped by the user when this process recorded it", async () => {
    const now = { ...stopped, timestamp: new Date(Date.now() + 1_000).toISOString() };
    expect(await owed(now, [])).toMatchObject([byTheUser]);
  });

  it.each([
    ["the parent's Task was cut by the same kind of record", closedBy("user_abort")],
    ["the parent's Task had ended", [at(taskEnd(), "10:00:02")]],
    [
      "a shutdown that names itself cut something after that Task",
      [at(taskEnd(), "10:00:02"), ...closedBy("server_shutdown")],
    ],
    [
      "a shutdown that names itself cut a later Task",
      [at(taskEnd(), "10:00:02"), at(taskBegin(), "10:00:08"), ...closedBy("server_shutdown")],
    ],
  ])("was stopped or cut by a restart when %s", async (_name, rest) => {
    expect(await owed(stopped, rest)).toMatchObject([unclear]);
  });

  it("is nothing when the parent's model stopped it and did not wait for the end", async () => {
    const note = `[abort issued; the current run of subagent_id ${HANDLE} is still stopping]`;
    const rest = [...call("input_subagent", note), ...closedBy("server_shutdown")];
    expect(await owed(stopped, rest)).toEqual([]);
  });
});
