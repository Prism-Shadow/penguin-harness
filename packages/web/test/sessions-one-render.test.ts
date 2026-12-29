// @vitest-environment jsdom
/**
 * How often the conversation list draws itself (state/sessions.tsx), through the real provider and
 * its event stream.
 *
 * - Several messages of the server within one frame are one render; what a person does is drawn at
 *   once, with what was said just before.
 * - A run that starts and ends within one frame is still told as finished.
 * - A request that waits draws its row, not the list. A row that has left the list while it still
 *   fades out does not ask again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Fragment, createElement as h, memo, useRef } from "react";
import { MemoryRouter } from "react-router";
import type { AgentSummary, ServerEvent, SessionInfo } from "@prismshadow/penguin-server/api";
import type { LaidOutSession } from "../src/lib/still-rows";
import { AuthProvider } from "../src/state/auth";
import { ProjectProvider, useProject } from "../src/state/project";
import {
  SessionsProvider,
  useSessionList,
  useSessionRow,
  useSessionRowNow,
  useSessionRows,
  useSessions,
  useSessionsBase,
} from "../src/state/sessions";
import { useCompletionNotifications } from "../src/state/use-completion-notifications";
import { sessionRowActivity } from "../src/lib/session-activity";
import { useSessionSeen } from "../src/lib/session-seen";
import { writeNotificationsEnabled } from "../src/lib/notification-pref";
import { ADMIN_ME } from "./helpers/admin-settings";
import {
  button,
  click,
  mount,
  run,
  settle,
  unmountAll,
  waitFor,
  waitForMotion,
} from "./helpers/dom";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";
import { socketWorld } from "./helpers/api-socket-world";

vi.mock("./socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("./socket-stand-in")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const P = "p";
const session = (sessionId: string, over: Partial<SessionInfo> = {}): SessionInfo => ({
  sessionId,
  projectId: P,
  agentId: "default_agent",
  provider: "anthropic",
  modelId: "claude-sonnet-4",
  workspace: "/w",
  approvalMode: "allow-all",
  sandbox: { mode: "danger-full-access", network: "open" },
  title: sessionId,
  createdAt: "2026-12-23T09:00:00.000Z",
  lastActiveAt: "2026-12-23T09:00:00.000Z",
  status: "idle",
  pendingApprovalCount: 0,
  pendingFollowUpCount: 0,
  hasTrace: true,
  archived: false,
  ...over,
});

/** The server's list, which each answer copies as JSON does. */
let listed: SessionInfo[];
let frames: Map<number, () => void>;
let finished: { sessionId: string; body: string }[];
let renders: SessionInfo[][];
let fetch: FakeFetch;

const frame = () =>
  run(() => {
    const due = [...frames.values()];
    frames.clear();
    for (const go of due) go();
  });
const says = (event: ServerEvent) => run(() => socketWorld.push("/api/events", event));
const state = (sessionId: string, now: SessionInfo["status"], minute: number): ServerEvent => ({
  type: "session_state",
  sessionId,
  projectId: P,
  state: now,
  lastActiveAt: `2026-12-23T10:${String(minute).padStart(2, "0")}:00.000Z`,
  hasTrace: true,
});
const title = (sessionId: string, words: string): ServerEvent =>
  ({ type: "session_title", sessionId, projectId: P, title: words }) as ServerEvent;
const last = () => renders.at(-1)!;
const row = (sessionId: string) => last().find((s) => s.sessionId === sessionId)!;

function Page() {
  const { sessions, remove } = useSessions();
  renders.push(sessions);
  return h(
    Fragment,
    null,
    h("button", { onClick: () => remove("b") }, "delete b"),
    h("button", { onClick: () => remove("a") }, "delete a"),
    h("p", null, sessions.length),
  );
}
/** A list with its rows, as the sidebar holds them: each render of the list and of a row. */
let drawn: string[];
const ListRow = memo(function ListRow({ laidOut }: { laidOut: LaidOutSession }) {
  const s = useSessionRow(laidOut);
  drawn.push(`${s.sessionId} ${s.status} ${s.pendingApprovalCount}`);
  return null;
});
function List() {
  const { sessions } = useSessionList();
  drawn.push("list");
  return sessions.map((s) => h(ListRow, { key: s.sessionId, laidOut: s }));
}
/**
 * A list whose rows outlive their conversations, as the sidebar's do while they fade out or the
 * pointer rests on it: each goes on with the row it was laid out with last.
 */
let left: Map<string, string>;
const LeavingRow = memo(function LeavingRow({ laidOut }: { laidOut: LaidOutSession }) {
  const s = useSessionRow(laidOut);
  const tasks = s.backgroundTasks?.processes ?? 0;
  left.set(s.sessionId, `${s.status} ${s.pendingApprovalCount} ${tasks}`);
  return null;
});
/** Draws the rows that have left in a place of their own, so that they are mounted anew. */
let leftNow: (sessionId: string) => SessionInfo;
function LeavingList() {
  const { sessions } = useSessionList();
  const rowNow = useSessionRowNow();
  const held = useRef(new Map<string, LaidOutSession>());
  for (const s of sessions) held.current.set(s.sessionId, s);
  leftNow = (sessionId) => rowNow(held.current.get(sessionId)!);
  const here = new Set(sessions.map((s) => s.sessionId));
  return [...held.current.values()].map((s) =>
    h(LeavingRow, { key: `${s.sessionId} ${here.has(s.sessionId)}`, laidOut: s }),
  );
}
let toProject: (projectId: string) => void;
function Projects() {
  toProject = useProject().setCurrentProjectId;
  return null;
}
function Notices() {
  useCompletionNotifications();
  return null;
}

async function open() {
  await mount(
    h(
      MemoryRouter,
      null,
      h(
        AuthProvider,
        null,
        h(
          ProjectProvider,
          null,
          h(
            SessionsProvider,
            { userEvents: [], children: null },
            h(Page),
            h(List),
            h(LeavingList),
            h(Projects),
            h(Notices),
          ),
        ),
      ),
    ),
  );
  await waitFor(() => renders.length > 0 && last().length === listed.length);
  await settle();
  await frame();
  renders.length = 0;
  expect(drawn).toContain("list");
  drawn.length = 0;
}

beforeEach(() => {
  listed = ["a", "b", "c"].map((id) => session(id));
  frames = new Map();
  finished = [];
  renders = [];
  drawn = [];
  left = new Map();
  localStorage.clear();
  localStorage.setItem("penguin.lastProjectId", P);
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (go: () => void) => (frames.set(++id, go), id));
  vi.stubGlobal("cancelAnimationFrame", (which: number) => frames.delete(which));
  // Only `frame` brings the next frame. The timer that stands in for one (lib/once-a-frame.ts)
  // carries the same function: on a slow machine it would come first.
  const later = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", ((go: () => void, ...more: [number?]) =>
    [...frames.values()].includes(go) ? undefined : later(go, ...more)) as typeof setTimeout);
  vi.stubGlobal("Notification", { permission: "granted" });
  vi.stubGlobal("penguinNotices", {
    finished: (notice: { sessionId: string; body: string }) => finished.push(notice),
    onOpen: () => () => undefined,
  });
  fetch = stubFetch((request) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === "/api/me/prefs") return json({ prefs: {} });
    if (request.path === "/api/projects")
      return json({
        projects: [
          { projectId: P, name: P, role: "owner", ownerUserId: "admin" },
          { projectId: "other", name: "other", role: "owner", ownerUserId: "admin" },
        ],
      });
    if (request.path === "/api/projects/other/agents") return json({ agents: [] });
    if (request.path === `/api/projects/${P}/agents`)
      return json({ agents: [{ agentId: "default_agent" } as AgentSummary] });
    if (request.path === `/api/projects/${P}/sessions/batch`)
      return json({ results: [{ agentId: "default_agent", ok: true, sessions: listed }] });
    return apiError(404, "not_found");
  });
});
afterEach(async () => {
  await unmountAll();
  socketWorld.reset();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("messages of the server", () => {
  it("within one frame they are one render, with all they said", async () => {
    await open();
    await says(state("b", "running", 1));
    await says(title("b", "First words"));
    await says(title("b", "A better name"));
    expect(renders).toHaveLength(0);
    await frame();
    expect(renders).toHaveLength(1);
    expect(row("b")).toMatchObject({ status: "running", title: "A better name" });
  });

  it("a person's own change is drawn at once, with what was said just before", async () => {
    await open();
    await says(state("a", "running", 1));
    await click(button("delete b"));
    expect(renders).toHaveLength(1);
    expect(last().map((s) => s.sessionId)).toEqual(["c", "a"]);
    expect(row("a").status).toBe("running");
    await frame();
    expect(renders).toHaveLength(1);
  });
});

describe("a finished run", () => {
  it("is told though it started and ended within one frame", async () => {
    writeNotificationsEnabled(true);
    await open();
    await says(state("b", "running", 1));
    await says(title("b", "Named"));
    await says(state("b", "idle", 2));
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ sessionId: "b", body: expect.stringContaining("Named") });
    await frame();
    expect(finished).toHaveLength(1);
  });
});

describe("a list of the conversations", () => {
  const waits = (sessionId: string, count: number): ServerEvent =>
    ({ type: "session_approvals", sessionId, projectId: P, count }) as ServerEvent;

  it("is not drawn for a request that waits: its row alone is, with the mark", async () => {
    await open();
    await says(waits("b", 1));
    await frame();
    expect(drawn).toEqual(["b idle 1"]);
  });
});

describe("a row whose conversation has left the list", () => {
  /** Deleted in another window: the list gathers such news for a moment. */
  const isDeleted = async (sessionId: string) => {
    await says({ type: "session_deleted", sessionId, projectId: P } as ServerEvent);
    await waitForMotion(() => last().every((s) => s.sessionId !== sessionId));
    await frame();
  };
  const asked = { status: "running", pendingApprovalCount: 1 } as const;
  const answers = async () => {
    await says({
      type: "session_approvals",
      sessionId: "b",
      projectId: P,
      count: 0,
    } as ServerEvent);
    await frame();
    expect(left.get("b")).toBe("running 0 0");
  };

  it("does not ask again after it was answered, as it is deleted elsewhere", async () => {
    listed = [session("a"), session("b", asked)];
    await open();
    expect(left.get("b")).toBe("running 1 0");
    await answers();
    await isDeleted("b");
    expect(left.get("b")).toBe("running 0 0");
    expect(leftNow("b").pendingApprovalCount).toBe(0);
  });

  it("does not ask again as the Project is switched", async () => {
    listed = [session("a"), session("b", asked)];
    await open();
    await answers();
    await run(() => toProject("other"));
    await waitFor(() => last().length === 0);
    await frame();
    expect(left.get("b")).toBe("running 0 0");
    expect(leftNow("b").pendingApprovalCount).toBe(0);
  });
});
