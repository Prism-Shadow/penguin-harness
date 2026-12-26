/**
 * The files a history window's replies name, sent beside its records (src/named-files.ts).
 *
 * - Given replies that name files, the `history` stream's page and the machine leg's envelope both
 *   say which of them exist, each as the reply spells it. What the user wrote, code that is no file
 *   name and a subagent's records are not looked at.
 * - Given a Workspace whose files are slow to say, the window goes out after the limit with what is
 *   known by then, the newest reply's files first; the rest is in neither list.
 * - Given a computer so busy that the limit passes while the process waits for its turn, the files
 *   are known all the same.
 * - Given a file that can't be looked at, it is in neither list; given replies that name no file,
 *   the window carries no lists.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistantText, sessionMeta, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/amsp";
import { lookAtNamedFiles } from "../src/named-files.js";
import type { HistoryLinesWindow, HistoryPage } from "../src/trace.js";
import { eventReader, waitFor } from "./fixtures/history-stream.js";
import { writeTraceFile } from "./helpers.js";
import { makeTraceApp, sessionRow, uniqueSessionId, uniqueUser, USER_HEADER } from "./route-app.js";
import type { TraceApp } from "./route-app.js";

const SID = uniqueSessionId();
/** The Workspace holds these. */
const there = new Set(["out/a.md", "docs/b.md"]);
const disk = {
  statExisting: async (_workspace: string, rels: string[]) => rels.filter((r) => there.has(r)),
};
const RECORDS = [
  userText("write `docs/b.md`"),
  assistantText("Wrote `/w/out/a.md`; not `old.md`, which `npm test` made with `x.y()`."),
];
const SAID = { existing: ["/w/out/a.md"], missing: ["old.md"] };

describe("a window of history", () => {
  let t: TraceApp;
  beforeAll(async () => {
    t = await makeTraceApp({ users: [uniqueUser("admin")], workspaceFiles: disk });
    t.access.grant("admin", "default_project");
    const row = sessionRow(SID, { workspace: "/w" });
    t.sessions.insert(row);
    await writeTraceFile(t.root, row.projectId, "default_agent", "2026-10-29", SID, 1, [
      sessionMeta({
        session_id: SID,
        provider: "custom",
        model_id: "m1",
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/tmp/a",
        workspace: row.workspace,
        source: "user",
      }),
      ...RECORDS,
    ]);
  });
  afterAll(() => t.removeRoot());

  const first = async (path: string, event: string) => {
    const res = await t.app.request(`/api/sessions/${SID}/${path}`, {
      headers: { [USER_HEADER]: "admin" },
    });
    const reader = eventReader(res);
    await waitFor(() => reader.has(event));
    await reader.stop();
    return JSON.parse(reader.events.find((e) => e.event === event)!.data) as unknown;
  };

  it("says beside the records which of the named files exist", async () => {
    const page = (await first("history?tailLimit=5", "page")) as HistoryPage;
    expect(page.namedFiles).toEqual(SAID);
  });

  it("says so to the server that reads this machine's history", async () => {
    const window = (await first("history-lines?tailLimit=5", "window")) as HistoryLinesWindow;
    expect(window.envelope.namedFiles).toEqual(SAID);
  });
});

describe("the look at the files", () => {
  afterEach(() => vi.useRealTimers());

  it("ends at its limit with what is known by then, the newest reply's files first", async () => {
    vi.useFakeTimers();
    const looked: string[] = [];
    const slow = {
      statExisting: (_workspace: string, rels: string[]) => {
        looked.push(...rels);
        return rels[0]!.startsWith("new") ? Promise.resolve(rels) : new Promise<string[]>(() => {});
      },
    };
    const replies = [assistantText("`old1.md` `old2.md` `old3.md`"), assistantText("`new.md`")];
    const said = lookAtNamedFiles(slow, "/w", replies);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await said).toEqual({ existing: ["new.md"], missing: [] });
    // A folder that hangs is not asked about all of them.
    expect(looked).toEqual(["new.md", "old1.md", "old2.md"]);
  });

  it("knows the files on a busy computer, where the process rarely runs", async () => {
    /** Another program has the processor. */
    const held = () => {
      const until = performance.now() + 60;
      while (performance.now() < until);
    };
    const busy = {
      statExisting: async (_workspace: string, rels: string[]) => {
        for (let step = 0; step < 3; step += 1)
          await new Promise<void>((r) => setImmediate(r)).then(held);
        return rels;
      },
    };
    const said = await lookAtNamedFiles(busy, "/w", [assistantText("`a.md`")]);
    expect(said).toEqual({ existing: ["a.md"], missing: [] });
  });

  it("leaves a file out that it can't look at", async () => {
    const broken = { statExisting: () => Promise.reject(new Error("EIO")) };
    expect(await lookAtNamedFiles(broken, "/w", RECORDS)).toEqual({ existing: [], missing: [] });
  });

  it("does not look for replies that name none, nor in a subagent's records", async () => {
    const child: AmspRecord = { ...assistantText("`out/a.md`"), origin: ["child"] };
    expect(await lookAtNamedFiles(disk, "/w", [assistantText("Done."), child])).toBeUndefined();
  });
});
