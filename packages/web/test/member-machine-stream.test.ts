// @vitest-environment jsdom
/**
 * The machines' event stream (state/sessions.tsx) is asked for by administrators alone: the server
 * refuses anyone else, and each refusal is an error in that person's Cost Center. It opens and
 * closes with the role, as the app learns of it.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { AuthProvider, useAuth } from "../src/state/auth";
import { ProjectProvider } from "../src/state/project";
import { SessionsProvider, useSessions } from "../src/state/sessions";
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

afterEach(async () => {
  await unmountAll();
  socketWorld.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("is open while the person is an administrator, and never asked for by a member", async () => {
  let isAdmin = false;
  const project = { projectId: "p1", name: "One", role: "owner", ownerUserId: "admin" };
  stubFetch(({ path }) => {
    if (path === "/api/me") return json({ ...ADMIN_ME, user: { ...ADMIN_ME.user, isAdmin } });
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === "/api/projects") return json({ projects: [project] });
    if (path.endsWith("/agents")) return json({ agents: [] });
    return apiError(404, "not_found");
  });
  const asked = vi.spyOn(socketWorld.apiSocket, "stream");
  let readMeAgain!: () => Promise<void>;
  const Probe = () => {
    readMeAgain = useAuth().refresh;
    return h("p", null, useSessions().loading ? "listing" : "listed");
  };
  const sessions = h(SessionsProvider, { userEvents: [], children: null }, h(Probe));
  const page = await mount(
    h(AuthProvider, null, h(SignedIn, null, h(ProjectProvider, null, sessions))),
  );
  await waitFor(() => page.container.textContent === "listed");
  await settle();
  const paths = () => asked.mock.calls.map(([path]) => path);
  expect(paths()).toContain("/api/events");
  expect(paths().filter((path) => path.includes("/machines/"))).toEqual([]);

  const open = () => socketWorld.streams.filter((s) => s.path.includes("/machines/")).length;
  for (isAdmin of [true, false]) {
    await run(() => readMeAgain());
    await settle();
    expect(open()).toBe(isAdmin ? 1 : 0);
  }
});
