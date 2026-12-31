/**
 * A caller that takes one final answer waits for the reports a replaced runtime still owes.
 *
 * - Given a Session whose runtime a credential change replaces while a subagent it started still
 *   owes a report, then the Session is not quiescent, before the replacement or after it.
 * - When the replaced runtime reports, the Session's present runtime starts a Task on the report,
 *   and the Session is quiescent once that Task has ended.
 * - When the work ends without a report instead, the caller is told to look again and finds the
 *   Session quiescent.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { taskBegin, taskEnd, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionManager } from "../src/session-manager.js";
import { fakeSession, sessionRow } from "./fixtures/session.js";

const row = sessionRow("session-replaced-owing");
let db: ReturnType<typeof openDatabase>;
let channels: ChannelHub;
let manager: SessionManager;
/** What the present runtime was given to run. */
let runs: AmspRecord[][];
let owed: boolean;
let notices: AmspRecord[];
let onNotice: () => void;
let onState: () => void;

beforeEach(async () => {
  db = openDatabase(":memory:", [SESSION_SCHEMA]);
  channels = new ChannelHub();
  const sessions = wire(SessionsRepo, { db });
  sessions.insert(row);
  runs = [];
  owed = true;
  notices = [];
  manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async () =>
        fakeSession(row.sessionId, {
          async *run(input) {
            runs.push(input);
            yield taskBegin();
            yield taskEnd();
          },
        }),
    },
    recorder: { record: async () => {} },
    log: () => {},
  });
  manager.adopt(
    row,
    fakeSession(row.sessionId, {
      hasRunningBackgroundSubagents: () => owed,
      hasPendingBackgroundNotices: () => notices.length > 0,
      hasOutstandingBackgroundWork: () => owed || notices.length > 0,
      takeBackgroundNotices: () => notices.splice(0),
      onBackgroundNotice: (listener) => (onNotice = listener),
      onBackgroundState: (listener) => (onState = listener),
    }),
  );
  expect(manager.isQuiescent(row.sessionId)).toBe(false);
  manager.invalidateProjectRuntimes(row.projectId);
  await manager.preload(row.sessionId);
  expect(manager.isQuiescent(row.sessionId)).toBe(false);
});
afterEach(async () => {
  await manager.shutdown();
  channels.dispose();
  db.close();
});

it("goes on until the present runtime has answered the replaced one's report", async () => {
  owed = false;
  notices.push(userText("[background_task_done]\nIt is done", "harness"));
  onNotice();
  expect(manager.isQuiescent(row.sessionId)).toBe(false);
  await vi.waitFor(() => expect(manager.isQuiescent(row.sessionId)).toBe(true));
  expect(runs).toHaveLength(1);
  expect(runs[0]![0]!.payload).toMatchObject({ text: expect.stringContaining("It is done") });
});

it("ends when the replaced runtime's work ends without a report", async () => {
  const seen: boolean[] = [];
  const stop = manager.watchQuiescence(row.sessionId, () =>
    seen.push(manager.isQuiescent(row.sessionId)),
  );
  owed = false;
  onState();
  await vi.waitFor(() => expect(seen).toContain(true));
  stop();
  expect(runs).toEqual([]);
});
