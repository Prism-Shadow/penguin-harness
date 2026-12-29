/**
 * What a stop of the server would cut off (SessionManager.workInProgress), which the desktop app
 * asks about before it quits.
 *
 * - Given Sessions at rest, loaded or not, it is nothing.
 * - Given a Session answering with a message waiting behind it, it is one chat and one message, and
 *   once both have run it is nothing again.
 * - Given what waits is the server's own (an organization's trigger), it is no message; a person's
 *   message with a switch's context behind it is one.
 * - Given a Session at rest that left a subagent working or a command running, the subagent counts
 *   as a chat still working and the command as a command; one that has ended counts as neither.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { SessionManager } from "../src/session-manager.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { waitFor } from "./helpers.js";

const NOTHING = { chats: 0, messages: 0, commands: 0 };

let db: ReturnType<typeof openDatabase>;
let sessions: SessionsRepo;
let channels: ChannelHub;
let manager: SessionManager;

beforeEach(() => {
  db = openDatabase(":memory:", [SESSION_SCHEMA]);
  sessions = wire(SessionsRepo, { db });
  channels = new ChannelHub();
  manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: { load: async (row) => fakeSession(row.sessionId) },
    recorder: { record: async () => {} },
    log: () => {},
  });
});

afterEach(async () => {
  await manager.shutdown();
  channels.dispose();
  db.close();
});

const adopt = (over: Parameters<typeof fakeSession>[1] = {}) => {
  const row = sessionRow(uniqueSessionId());
  sessions.insert(row);
  manager.adopt(row, fakeSession(row.sessionId, over));
  return row.sessionId;
};

const text = (value: string, sender?: "server" | "harness"): AmspRecord => ({
  timestamp: "2026-12-22T00:00:00.000Z",
  type: "model_msg",
  payload: { type: "text", role: "user", text: value, ...(sender ? { sender } : {}) },
});

it("is nothing while every Session rests", () => {
  adopt();
  expect(manager.workInProgress()).toEqual(NOTHING);
});

it("is the answer in progress and the message behind it, until both have run", async () => {
  const ends: Array<() => void> = [];
  const id = adopt({
    run: async function* () {
      await new Promise<void>((resolve) => ends.push(resolve));
      yield* [];
    },
  });
  await manager.startTask(id, [text("first")]);
  await manager.startTask(id, [text("second")], { queueIfBusy: true });
  expect(manager.workInProgress()).toEqual({ chats: 1, messages: 1, commands: 0 });

  await waitFor(() => ends.length === 1);
  ends[0]!();
  await waitFor(() => ends.length === 2);
  expect(manager.workInProgress()).toEqual({ chats: 1, messages: 0, commands: 0 });
  ends[1]!();
  await waitFor(() => manager.statusOf(id) === "idle");
  expect(manager.workInProgress()).toEqual(NOTHING);
});

it("counts the messages of a person, not what the server sends for itself", async () => {
  const ends: Array<() => void> = [];
  const id = adopt({
    run: async function* () {
      await new Promise<void>((resolve) => ends.push(resolve));
      yield* [];
    },
    runUserPromptHook: async () => ({ context: "the switch's context" }),
  });
  await manager.startTask(id, [text("first")]);
  await manager.startTask(id, [text("a trigger", "server")], { queueIfBusy: true });
  expect(manager.workInProgress()).toEqual({ chats: 1, messages: 0, commands: 0 });
  await manager.startTask(id, [text("second")], { queueIfBusy: true, promptHooks: ["plan"] });
  expect(manager.workInProgress()).toEqual({ chats: 1, messages: 1, commands: 0 });

  for (let run = 1; run <= 3; run++) {
    await waitFor(() => ends.length === run);
    ends[run - 1]!();
  }
  await waitFor(() => manager.statusOf(id) === "idle");
});

it("is what a Session left working in the background, not what has ended there", () => {
  const command = { pid: 1, cmd: "serve", cwd: "/tmp/w", startedAt: 0 };
  adopt({
    listBackgroundCommands: () => [
      { ...command, processId: "p1", running: true },
      { ...command, processId: "p2", running: false },
    ],
  });
  expect(manager.workInProgress()).toEqual({ chats: 0, messages: 0, commands: 1 });
  adopt({
    listBackgroundSubagents: () =>
      [
        { subagentId: "s1", running: true },
        { subagentId: "s2", running: false },
      ] as never,
  });
  expect(manager.workInProgress()).toEqual({ chats: 1, messages: 0, commands: 1 });
});
