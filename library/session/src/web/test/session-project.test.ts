/**
 * session-project.ts unit tests: the Project isolation of a deep-linked Session, the probe
 * key that scopes a failed lookup to its Project, how the chat page settles which Session
 * the route names when the loaded list does not hold it, and what it does once that is settled:
 *
 * - a Session on screen is shown, and one nobody has answered for yet is waited for;
 * - a Session of another Project is never the routed one, listed or looked up, so a Project
 *   switch never shows the previous Project's conversation;
 * - a route naming no Session and one of another Project (a Project switch) open the latest
 *   conversation;
 * - a Session known to be deleted, one that was open here and is not there any more, one the
 *   server never had and one nobody answered about are each said in place, never replaced by
 *   another conversation;
 * - an archived Session is shown as its stub, never as a conversation (so nothing reads its
 *   transcript), and the same Session unarchived is the conversation again.
 */
import { describe, expect, it } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  resolveRoutedSession,
  routeSessionOutcome,
  routedView,
  sessionForProject,
  sessionProbeKey,
} from "@prismshadow/penguin-library-session/web/chat/session-project";

const SESSION: SessionInfo = {
  sessionId: "session-a",
  projectId: "project-a",
  agentId: "default_agent",
  provider: "anthropic",
  modelId: "claude-sonnet-4",
  workspace: "/workspace",
  approvalMode: "allow-all",
  sandbox: { mode: "danger-full-access", network: "open" },
  createdAt: "2026-08-24T00:00:00.000Z",
  lastActiveAt: "2026-08-24T00:00:00.000Z",
  status: "idle",
  pendingApprovalCount: 0,
  pendingFollowUpCount: 0,
  hasTrace: true,
  archived: false,
};

describe("Session Project isolation", () => {
  it("accepts a deep-linked Session from the current Project", () => {
    expect(sessionForProject(SESSION, "project-a")).toBe(SESSION);
  });

  it("rejects a deep-linked Session from another Project", () => {
    expect(sessionForProject(SESSION, "project-b")).toBeNull();
  });

  it("does not reuse a probe failure after switching Projects", () => {
    expect(sessionProbeKey("project-a", SESSION.sessionId)).not.toBe(
      sessionProbeKey("project-b", SESSION.sessionId),
    );
  });
});

describe("resolveRoutedSession", () => {
  const other: SessionInfo = { ...SESSION, sessionId: "session-b" };

  it("takes the list's row when it holds one", () => {
    expect(resolveRoutedSession("session-a", [other, SESSION], null, "project-a")).toBe(SESSION);
  });

  it("prefers the list's row over the fetched one — the list is the row events keep current", () => {
    const stale: SessionInfo = { ...SESSION, status: "running" };
    expect(resolveRoutedSession("session-a", [SESSION], stale, "project-a")).toBe(SESSION);
  });

  it("falls back to the fetched row, which is what survives a list reload dropping it", () => {
    // An organization's desk opened from the org chart: never in the development list, and
    // dropped from the store again by the next reload.
    expect(resolveRoutedSession("session-a", [], SESSION, "project-a")).toBe(SESSION);
    expect(resolveRoutedSession("session-a", [other], SESSION, "project-a")).toBe(SESSION);
  });

  it("ignores a fetched row for another id, and answers nothing without a route", () => {
    expect(resolveRoutedSession("session-a", [], other, "project-a")).toBeNull();
    expect(resolveRoutedSession(null, [SESSION], SESSION, "project-a")).toBeNull();
  });

  it("after a switch to another Project, neither the looked-up row nor a listed one is the routed Session", () => {
    // The route and the lookup's copy outlive the switch; shown under project-b they would
    // render that Project with project-a's conversation and Agent.
    expect(resolveRoutedSession("session-a", [], SESSION, "project-b")).toBeNull();
    expect(resolveRoutedSession("session-a", [SESSION], SESSION, "project-b")).toBeNull();
  });

  it("answers nothing for a suffix-shaped id: links carry the Session's full id only", () => {
    const full: SessionInfo = { ...SESSION, sessionId: "session-2026-11-10-10-40-17-2556a209" };
    // No suffix matching: a bare 8-hex id names no Session here, and the direct lookup of it
    // is the 404 the page owns up to in place.
    expect(resolveRoutedSession("2556a209", [full], full, "project-a")).toBeNull();
  });
});

describe("routedView", () => {
  it("shows an archived Session as its stub and never as the conversation", () => {
    const archived: SessionInfo = { ...SESSION, archived: true };
    expect(routedView(archived)).toEqual({ conversation: null, archived });
  });

  it("shows the same Session unarchived as the conversation, and nothing without a route", () => {
    expect(routedView(SESSION)).toEqual({ conversation: SESSION, archived: null });
    expect(routedView(null)).toEqual({ conversation: null, archived: null });
  });
});

describe("routeSessionOutcome", () => {
  const settled = {
    shown: false,
    pending: false,
    routeSessionId: "session-a",
    deleted: false,
    missing: false,
  };

  it("shows a Session on screen, and waits for one nobody has answered for yet", () => {
    expect(routeSessionOutcome({ ...settled, shown: true, missing: true })).toBe("show");
    expect(routeSessionOutcome({ ...settled, pending: true })).toBe("wait");
  });

  it("opens the latest conversation when the route names no Session", () => {
    expect(routeSessionOutcome({ ...settled, routeSessionId: null })).toBe("redirect");
  });

  it("says in place that the Session was deleted, whoever asked or was still asking for it", () => {
    expect(routeSessionOutcome({ ...settled, deleted: true })).toBe("deleted");
    expect(routeSessionOutcome({ ...settled, deleted: true, pending: true })).toBe("deleted");
    expect(routeSessionOutcome({ ...settled, deleted: true, missing: true })).toBe("deleted");
  });

  it("says that a Session was deleted when it was open here and the server has it no more", () => {
    expect(routeSessionOutcome({ ...settled, missing: true, wasOpen: true })).toBe("deleted");
  });

  it("says in place that nobody answered about the Session, rather than opening another", () => {
    expect(routeSessionOutcome({ ...settled, unanswered: true })).toBe("unanswered");
  });

  it("opens the latest conversation for a Session of another Project, as a Project switch leaves behind", () => {
    expect(routeSessionOutcome(settled)).toBe("redirect");
  });

  it("says in place that the machine holding the Session refuses this server, neither gone nor another", () => {
    expect(routeSessionOutcome({ ...settled, refused: true })).toBe("refused");
    expect(routeSessionOutcome({ ...settled, refused: true, shown: true })).toBe("show");
  });

  it("says in place that a Session the server does not have is gone, rather than opening another", () => {
    expect(routeSessionOutcome({ ...settled, missing: true })).toBe("notFound");
  });
});
