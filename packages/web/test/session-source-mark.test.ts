/**
 * The source mark of a Session a program opened (lib/session-source-mark.ts), on the archive
 * page's rows and on a sidebar row the user kept.
 *
 * - Every source is drawn in Kubai line, the set of the other marks in the row's end column.
 *
 * - Given an API, scheduled or CLI Session, archived or kept, it carries one mark with a
 *   tooltip, and no two sources share a drawing or a name.
 * - Given a person's conversation (`user`, or a row not yet classified), a subagent or a
 *   company Session, it carries no source mark.
 * - Given a scheduled task's Session, its mark is not the alarm clock: that mark belongs to a
 *   task still to fire into a conversation, and one row must not show two alarms.
 * - In English, no mark falls back to a Chinese name.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { SessionInfo, SessionSource } from "@prismshadow/penguin-server/api";
import { AlarmClockIcon } from "kubai-icons-react/line";
import { backgroundSourceMark, programSource } from "../src/lib/session-source-mark";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

afterEach(() => setActiveStrings(zh));

function session(over: { source?: SessionSource; archived?: boolean } = {}): SessionInfo {
  return {
    sessionId: "session-1",
    projectId: "proj",
    agentId: "default_agent",
    provider: "custom",
    modelId: "m1",
    workspace: "/srv/a",
    approvalMode: "allow-all",
    sandbox: { mode: "danger-full-access", network: "open" },
    createdAt: "2026-10-07T10:00:00.000Z",
    lastActiveAt: "2026-10-07T10:00:00.000Z",
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: over.archived ?? false,
    ...(over.source !== undefined ? { source: over.source } : {}),
  };
}

const PROGRAMS = ["api", "schedule", "cli"] as const;

describe("backgroundSourceMark", () => {
  it("marks a program's Session, archived or kept, each source with a drawing and a name of its own", () => {
    for (const archived of [true, false]) {
      const marks = PROGRAMS.map((source) => backgroundSourceMark(session({ source, archived })));
      for (const mark of marks) {
        expect(mark?.sourceIcon).toBeTruthy();
        expect(mark?.sourceLabel).toBeTruthy();
      }
      expect(new Set(marks.map((m) => m?.sourceIcon)).size).toBe(PROGRAMS.length);
      expect(new Set(marks.map((m) => m?.sourceLabel)).size).toBe(PROGRAMS.length);
    }
  });

  it("leaves a person's conversation, a subagent and a company Session unmarked", () => {
    expect(backgroundSourceMark(session({ source: "user" }))).toBeNull();
    expect(backgroundSourceMark(session())).toBeNull();
    expect(backgroundSourceMark(session({ source: "user", archived: true }))).toBeNull();
    expect(backgroundSourceMark(session({ source: "subagent" }))).toBeNull();
    expect(backgroundSourceMark(session({ source: "company" }))).toBeNull();
  });

  it("never draws a scheduled task's Session with the alarm clock a task still to fire uses", () => {
    expect(backgroundSourceMark(session({ source: "schedule" }))?.sourceIcon).not.toBe(
      AlarmClockIcon,
    );
  });

  it("marks a Workbench page's Session as the workbench it is", () => {
    const page = session({ source: "page-2026-11-23-09-05-07-abcdef12" });
    expect(backgroundSourceMark(page)).toEqual(
      backgroundSourceMark(session({ source: "workbench" })),
    );
    expect(programSource(page)).toBe("workbench");
  });

  it("names every source in English without falling back to Chinese", () => {
    setActiveStrings(en);
    for (const source of PROGRAMS) {
      expect(backgroundSourceMark(session({ source }))?.sourceLabel).not.toMatch(/\p{Script=Han}/u);
    }
    expect(
      backgroundSourceMark(session({ source: "page-2026-11-23-09-05-07-abcdef12" }))?.sourceLabel,
    ).not.toMatch(/\p{Script=Han}/u);
  });
});
