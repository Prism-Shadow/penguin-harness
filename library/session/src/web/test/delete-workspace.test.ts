/**
 * The sidebar's "delete workspace" (features/session-list/delete-workspace.ts): a group's active
 * conversations are archived on the server that holds them, then the group leaves the list and
 * its registry entry goes.
 *
 * - Given a Workspace with no active conversations, it is removed without asking any server.
 * - Given a Workspace with conversations, its server is asked once, with the machine id beside
 *   the path; then the open conversation is left (when it is in the group) before the group is
 *   archived locally, the registry entry goes, and the answer carries the server's count.
 * - Given the server refuses, nothing is removed, nothing is archived locally, and the error
 *   comes back.
 * - Given conversations that came in since the question, they are left out of the local archive and
 *   the Workspace keeps its entry.
 * - Given an archived conversation or a subagent's of the same directory, it is not among the rows
 *   that go, so its page is not left.
 * - Given the question, it says its server's numbers, not the list's; the list's stand for a
 *   machine too old to count and for a group known to be empty, and any other failure is handed on.
 * - Given a machine's group, the request goes over the wire to that machine's proxy path with
 *   the group's path as `workspaceGroup` (the merged temporary group as `temp`).
 * - Given a 404 for the route from a machine, it reads as a machine too old for it; the same
 *   status for a Project the user cannot open, or from this server, does not.
 */
import { describe, expect, it } from "vitest";
import * as api from "@prismshadow/penguin-web/internal";
import { ApiError, workspaceGroupKey } from "@prismshadow/penguin-web/internal";
import type { SessionInfo, SessionsArchiveResponse } from "@prismshadow/penguin-server/api";
import {
  countForQuestion,
  deleteWorkspaceGroup,
  isOutdatedMachine,
  rowsGoing,
  type DeleteWorkspaceDeps,
  type DeleteWorkspaceTarget,
} from "@prismshadow/penguin-library-session/web/session-list/delete-workspace";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const MACHINE = "noeSE0FFHhNXl2J5";
const COUNTED = "2026-12-25T08:00:00.000Z";

const target = (over: Partial<DeleteWorkspaceTarget> = {}): DeleteWorkspaceTarget => ({
  key: workspaceGroupKey("/srv/app", MACHINE),
  path: "/srv/app",
  machineId: MACHINE,
  label: "app",
  count: 3,
  running: 0,
  waiting: 0,
  asOf: COUNTED,
  ...over,
});

/** Deps that record every call in order; `archive` answers with `answer`. */
function recorded(answer: () => Promise<SessionsArchiveResponse>) {
  const calls: string[] = [];
  const deps: DeleteWorkspaceDeps = {
    archive: (group, machineId, until) => {
      calls.push(`archive ${group} on ${machineId ?? "here"} until ${until}`);
      return answer();
    },
    leaveIfOpenIn: (key, kept) => calls.push(["leave", key, ...kept].join(" ")),
    archiveGroup: (key, kept) => calls.push(["archiveGroup", key, ...kept].join(" ")),
    unregister: (path, machineId) => calls.push(`unregister ${path} on ${machineId ?? "here"}`),
  };
  return { calls, deps };
}

describe("deleting a Workspace group", () => {
  it("removes an empty Workspace without asking any server", async () => {
    const { calls, deps } = recorded(() => Promise.reject(new Error("must not be asked")));
    expect(await deleteWorkspaceGroup(target({ count: 0 }), deps)).toEqual({
      ok: true,
      archived: 0,
      stayed: 0,
    });
    expect(calls).toEqual([`unregister /srv/app on ${MACHINE}`]);
  });

  it("asks the group's server once, then leaves the open conversation, archives the group and drops its entry", async () => {
    const { calls, deps } = recorded(() => Promise.resolve({ done: 5 }));
    const key = workspaceGroupKey("/srv/app", MACHINE);
    expect(await deleteWorkspaceGroup(target(), deps)).toEqual({
      ok: true,
      archived: 5,
      stayed: 0,
    });
    // Leaving comes before the local archive: the page must not paint the stub of a row it is
    // about to drop.
    expect(calls).toEqual([
      `archive /srv/app on ${MACHINE} until ${COUNTED}`,
      `leave ${key}`,
      `archiveGroup ${key}`,
      `unregister /srv/app on ${MACHINE}`,
    ]);
  });

  it("removes nothing when the server refuses, and hands the error back", async () => {
    const refusal = new ApiError(500, "internal", "boom");
    const { calls, deps } = recorded(() => Promise.reject(refusal));
    expect(await deleteWorkspaceGroup(target(), deps)).toEqual({ ok: false, error: refusal });
    expect(calls).toEqual([`archive /srv/app on ${MACHINE} until ${COUNTED}`]);
  });

  it("leaves what came in since the question, and the Workspace with it", async () => {
    const { calls, deps } = recorded(() => Promise.resolve({ done: 3, kept: ["new"] }));
    const { key } = target();
    expect(await deleteWorkspaceGroup(target(), deps)).toEqual({
      ok: true,
      archived: 3,
      stayed: 1,
    });
    expect(calls).toEqual([
      `archive /srv/app on ${MACHINE} until ${COUNTED}`,
      `leave ${key} new`,
      `archiveGroup ${key} new`,
    ]);
  });

  it("takes along the group's own sidebar rows, and no archived or subagent one", () => {
    const row = (sessionId: string, over: Partial<SessionInfo> = {}) =>
      ({ sessionId, workspace: "/w", source: "user", archived: false, ...over }) as SessionInfo;
    const held = [
      row("goes"),
      row("new"),
      row("archived", { archived: true }),
      row("subagent", { source: "subagent" }),
      row("elsewhere", { workspace: "/x" }),
    ];
    const going = rowsGoing(held, workspaceGroupKey("/w", null), ["new"]);
    expect(going.map((s) => s.sessionId)).toEqual(["goes"]);
  });

  it("asks with the numbers of the group's server, not the list's", async () => {
    const listed = target({ asOf: null });
    const numbers = { count: 8, running: 1, waiting: 0, asOf: COUNTED };
    const fetch = stubFetch(() => json(numbers));
    const count = (group: string, machineId: string | null) =>
      api.countWorkspaceSessions("p", group, machineId);
    expect(await countForQuestion(listed, count)).toEqual({ ...listed, ...numbers });
    const [asked] = fetch.requests;
    expect([asked!.method, asked!.machine, asked!.path]).toEqual([
      "GET",
      MACHINE,
      "/api/projects/p/sessions/archive",
    ]);

    // A machine too old to count, and a group the list knows to be empty on one out of reach.
    stubFetch(() => new Response(null, { status: 404 }));
    expect(await countForQuestion(listed, count)).toBe(listed);
    stubFetch(() => apiError(502, "machine_unreachable"));
    const empty = target({ count: 0, asOf: null });
    expect(await countForQuestion(empty, count)).toBe(empty);
    await expect(countForQuestion(listed, count)).rejects.toThrow();
  });

  it("sends a machine's group to that machine's proxy path, by path or as `temp`", async () => {
    const fetch = stubFetch(() => json({ done: 2 }));
    const { deps } = recorded(() => Promise.resolve({ done: 0 }));
    const wired: DeleteWorkspaceDeps = {
      ...deps,
      archive: (group, machineId, until) =>
        api.archiveWorkspaceSessions("p", group, machineId, until),
    };
    expect(await deleteWorkspaceGroup(target(), wired)).toEqual({
      ok: true,
      archived: 2,
      stayed: 0,
    });
    const tempKey = workspaceGroupKey("/x/agents/a/workspaces/tmp-0123abcd", MACHINE);
    await deleteWorkspaceGroup(target({ key: tempKey }), wired);
    expect(
      fetch.requests.map(({ method, machine, path, body }) => ({ method, machine, path, body })),
    ).toEqual([
      {
        method: "POST",
        machine: MACHINE,
        path: "/api/projects/p/sessions/archive",
        body: { workspaceGroup: "/srv/app", until: COUNTED },
      },
      {
        method: "POST",
        machine: MACHINE,
        path: "/api/projects/p/sessions/archive",
        body: { workspaceGroup: "temp", until: COUNTED },
      },
    ]);
  });

  it("tells a machine too old for the route apart from a Project the user cannot open", async () => {
    const failure = async (response: Response, machineId: string | null) => {
      stubFetch(() => response);
      const outcome = await deleteWorkspaceGroup(target({ machineId }), {
        ...recorded(() => Promise.resolve({ done: 0 })).deps,
        archive: (group, machine) => api.archiveWorkspaceSessions("p", group, machine),
      });
      if (outcome.ok) throw new Error("the delete should have failed");
      return isOutdatedMachine(outcome.error, machineId);
    };
    // A build that predates the route answers its unknown-route 404, with no error body.
    expect(await failure(new Response(null, { status: 404 }), MACHINE)).toBe(true);
    expect(await failure(apiError(404, "project_not_found"), MACHINE)).toBe(false);
    expect(await failure(new Response(null, { status: 404 }), null)).toBe(false);
    expect(await failure(apiError(502, "machine_unreachable"), MACHINE)).toBe(false);
  });
});
