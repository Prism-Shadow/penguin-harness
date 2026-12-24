// @vitest-environment jsdom
/**
 * Who asks for the machines' event stream (state/sessions.tsx): administrators, whom alone the
 * server lets read it. A refusal is an error of the person who asked, and the Cost Center lists it.
 *
 * - Given a member, the stream is never asked for, not after a switch of Project either; their own
 *   event stream is open.
 * - Given an administrator, one stream is open, for the Project on screen, and what it says of a
 *   machine reaches the page; reading the person again opens no other.
 * - Given a role that changes while the app is open, the stream opens and closes with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { MeResponse } from "@prismshadow/penguin-server/api";
import { AuthProvider, useAuth } from "../src/state/auth";
import { ProjectProvider, useProject } from "../src/state/project";
import { SessionsProvider, useSessions } from "../src/state/sessions";
import { subscribeUserEvents } from "../src/lib/amsp/user-events";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { SignedIn } from "./helpers/signed-in";
import { socketWorld } from "./helpers/api-socket-world";

vi.mock("./socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("./socket-stand-in")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const streamOf = (projectId: string) => `/api/projects/${projectId}/machines/events`;

/** Every stream the page asked for, closed ones too. */
let asked: string[];
let me: MeResponse;
let toProject: (projectId: string) => void;
let readMeAgain: () => Promise<void>;

const machineStreams = () =>
  socketWorld.streams.map((s) => s.path).filter((path) => path.includes("/machines/"));

function Probe() {
  toProject = useProject().setCurrentProjectId;
  readMeAgain = useAuth().refresh;
  return h("p", null, useSessions().loading ? "listing" : "listed");
}

async function open(isAdmin: boolean) {
  me = { ...ADMIN_ME, user: { ...ADMIN_ME.user, isAdmin } };
  const page = await mount(
    h(
      AuthProvider,
      null,
      h(
        SignedIn,
        null,
        h(ProjectProvider, null, h(SessionsProvider, { userEvents: [], children: null }, h(Probe))),
      ),
    ),
  );
  await waitFor(() => page.container.textContent === "listed");
  await settle();
}

beforeEach(() => {
  asked = [];
  localStorage.clear();
  localStorage.setItem("penguin.lastProjectId", "one");
  const stream = socketWorld.apiSocket.stream;
  vi.spyOn(socketWorld.apiSocket, "stream").mockImplementation((path, handlers) => {
    asked.push(path);
    return stream(path, handlers);
  });
  stubFetch((request) => {
    if (request.path === "/api/me") return json(me);
    if (request.path === "/api/me/prefs") return json({ prefs: {} });
    if (request.path === "/api/projects")
      return json({
        projects: ["one", "two"].map((id) => ({
          projectId: id,
          name: id,
          role: "owner",
          ownerUserId: "admin",
        })),
      });
    if (request.path.endsWith("/agents")) return json({ agents: [] });
    return apiError(404, "not_found");
  });
});
afterEach(async () => {
  await unmountAll();
  socketWorld.reset();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the machines' event stream", () => {
  it("is never asked for by a member", async () => {
    await open(false);
    await run(() => toProject("two"));
    await settle();
    expect(asked).toContain("/api/events");
    expect(asked.filter((path) => path.includes("/machines/"))).toEqual([]);
  });

  it("is one for an administrator, of the Project on screen, and is heard", async () => {
    await open(true);
    expect(machineStreams()).toEqual([streamOf("one")]);
    const heard: unknown[] = [];
    const stop = subscribeUserEvents((event) => heard.push(event));
    const frame = { machineId: "M", event: { type: "session_deleted", sessionId: "s" } };
    await run(() => socketWorld.emit("/machines/events", "machine_event", frame));
    stop();
    expect(heard).toEqual([{ type: "machine_event", ...frame }]);
    // The same person read again (a saved profile) is no reason to open it anew.
    me = { ...me, user: { ...me.user } };
    await run(() => readMeAgain());
    await settle();
    expect(asked.filter((path) => path.includes("/machines/"))).toEqual([streamOf("one")]);
    await run(() => toProject("two"));
    await settle();
    expect(machineStreams()).toEqual([streamOf("two")]);
  });

  it("opens and closes with the person's role", async () => {
    await open(false);
    const becomes = async (isAdmin: boolean) => {
      me = { ...me, user: { ...me.user, isAdmin } };
      await run(() => readMeAgain());
      await settle();
    };
    await becomes(true);
    expect(machineStreams()).toEqual([streamOf("one")]);
    await becomes(false);
    expect(machineStreams()).toEqual([]);
  });
});
