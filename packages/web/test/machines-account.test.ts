// @vitest-environment jsdom
/**
 * The Project's machines as one live account (the machines domain's machines-account.tsx): what
 * every machine surface (the Machines page, the composer's machine link, the Session list's
 * sources, the terminals) reads, so all of them see the same machines at the same moment.
 *
 * - Given an admin, the list is read once when the account mounts, and again each time the
 *   server says it changed; changes that arrive while a read is in flight cost one more read,
 *   not one each, and the account ends on the newest answer.
 * - Given a Project switch while a read about the old Project is in flight, its late answer is
 *   dropped: the new Project's machines stand, and nothing of the old one shows meanwhile.
 * - Given a read that fails, the last list stands, the failure says why and offers its report,
 *   and the account is settled — a surface waiting on it does not wait forever.
 * - Given a member (not an admin), nothing is read and the account is settled at once.
 * - Given an answer a request already brought (every machines POST answers with the list), the
 *   account takes it without reading again.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { MachineInfo, MachinesResponse, MeResponse } from "@prismshadow/penguin-server/api";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mount, run, settle, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const PROJECTS = ["alpha", "beta"] as const;
type ProjectId = (typeof PROJECTS)[number];

const MEMBER_ME: MeResponse = { ...ADMIN_ME, user: { ...ADMIN_ME.user, isAdmin: false } };

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

/** A machine list naming one remote machine by `alias`. */
function machineList(alias: string): MachinesResponse {
  const machine: MachineInfo = {
    id: `ssh:${alias}`,
    alias,
    installed: { version: "0.2.16", at: "2026-10-15T00:00:00Z" },
    machineId: `${alias}-id`,
    local: false,
    connection: { pid: 1 },
    socket: null,
    api: null,
    status: null,
    root: "~/.penguin/data",
  };
  return { machines: [machine], imageVersion: "0.2.16", job: null, jobs: [] };
}

/**
 * The server: the signed-in user, two Projects, and each Project's machine list as the test sets
 * it. A machines read takes its answer when it is asked, and can be held until released (a read
 * in flight) — all at once, or one Project's at a time — or refused.
 */
function machinesServer(me: MeResponse = ADMIN_ME) {
  const lists: Record<ProjectId, MachinesResponse> = {
    alpha: machineList("alpha-box"),
    beta: machineList("beta-box"),
  };
  let holding = false;
  let held: Array<{ projectId: string; open: () => void }> = [];
  let refusing = false;
  const fetch = stubFetch(async (request) => {
    if (request.path === "/api/me") return json(me);
    if (request.path === "/api/me/prefs") return json({ prefs: {} });
    if (request.path === "/api/projects") {
      return json({
        projects: PROJECTS.map((projectId) => ({
          projectId,
          name: projectId,
          role: "owner",
          ownerUserId: "admin",
          createdAt: "2026-01-01T00:00:00Z",
        })),
      });
    }
    const machines = /^\/api\/projects\/([^/]+)\/machines$/.exec(request.path);
    if (machines !== null) {
      const projectId = machines[1]!;
      const answer = refusing
        ? apiError(503, "machines_unreadable", "The machine list could not be read.")
        : json(lists[projectId as ProjectId]);
      if (holding) await new Promise<void>((open) => held.push({ projectId, open }));
      return answer;
    }
    if (/^\/api\/projects\/[^/]+\/agents$/.test(request.path)) return json({ agents: [] });
    return apiError(404, "not_found");
  });
  return {
    lists,
    /** The machines reads so far, by Project. */
    reads: (projectId?: ProjectId) =>
      fetch.requests.filter((r) =>
        projectId === undefined
          ? r.path.endsWith("/machines")
          : r.path === `/api/projects/${projectId}/machines`,
      ),
    hold() {
      holding = true;
    },
    /** Answers the held reads — only `projectId`'s when named — and holds no more. */
    async release(projectId?: ProjectId) {
      holding = false;
      const going = held.filter((h) => projectId === undefined || h.projectId === projectId);
      held = held.filter((h) => !going.includes(h));
      for (const { open } of going) open();
      await settle();
      await settle();
    },
    refuse() {
      refusing = true;
    },
  };
}

/** The account and the Project store, from one module graph (they share contexts). */
async function mountAccount() {
  vi.resetModules();
  const machines = await import("@prismshadow/penguin-library-machine/web");
  const servers = await import("../src/state/servers");
  const auth = await import("../src/state/auth");
  const project = await import("../src/state/project");
  const handles: { switchTo?: (projectId: string) => void } = {};
  function Probe() {
    const account = servers.useServers();
    handles.switchTo = project.useProject().setCurrentProjectId;
    const aliases = account.machines.map((m) => m.label).join(",") || "—";
    return h("p", null, `${account.settled ? "settled" : "waiting"} ${aliases} `, account.error);
  }
  const mounted = await mount(
    h(
      auth.AuthProvider,
      null,
      h(project.ProjectProvider, null, h(machines.MachinesProvider, null, h(Probe))),
    ),
  );
  await settle();
  await settle();
  return {
    shown: () => mounted.container.textContent?.trim() ?? "",
    changed: () => run(() => machines.publishMachinesChanged()),
    switchTo: (projectId: ProjectId) => run(() => handles.switchTo!(projectId)),
    accept: (next: MachinesResponse) => run(() => machines.machinesAccountSnapshot().accept(next)),
    /** What the servers seam holds for a scope, read outside React. */
    seam: (scope: { userId: string | null; projectId: string | null }) =>
      servers.serversAccountSnapshot(scope),
    unmount: () => mounted.unmount(),
  };
}

/**
 * The account with a fleet reader mounted BESIDE the provider, like a page in the app's tree (the
 * reader reads the domain store, not a context, so it needs no ancestor). A Project switch
 * renders the reader while the provider has not re-read anything yet: what it shows then is what
 * the raw store hands out under the new Project.
 */
async function mountAccountWithFleetReader() {
  vi.resetModules();
  const machines = await import("@prismshadow/penguin-library-machine/web");
  const servers = await import("../src/state/servers");
  const auth = await import("../src/state/auth");
  const project = await import("../src/state/project");
  const handles: {
    switchTo?: (projectId: string) => void;
    fleet?: () => string;
  } = {};
  /** The domain store and the fleet's Agent lists, as a page beside the provider reads them. */
  function FleetReader() {
    const { currentProject, setCurrentProjectId } = project.useProject();
    const projectId = currentProject?.projectId ?? null;
    const raw = machines.useMachines();
    servers.useServerAgents(projectId);
    handles.switchTo = setCurrentProjectId;
    handles.fleet = () =>
      `${raw.settled ? "settled" : "waiting"} ${raw.state?.machines.map((m) => m.alias).join(",") || "—"}`;
    return null;
  }
  function Probe() {
    const account = servers.useServers();
    const aliases = account.machines.map((m) => m.label).join(",") || "—";
    return h("p", null, `${account.settled ? "settled" : "waiting"} ${aliases} `, account.error);
  }
  const mounted = await mount(
    h(
      auth.AuthProvider,
      null,
      h(
        project.ProjectProvider,
        null,
        h(machines.MachinesProvider, null, h(FleetReader), h(Probe)),
      ),
    ),
  );
  await settle();
  await settle();
  return {
    shown: () => mounted.container.textContent?.trim() ?? "",
    /** What the fleet reader beside the provider is shown. */
    fleetShown: () => handles.fleet!(),
    switchTo: (projectId: ProjectId) => run(() => handles.switchTo!(projectId)),
    unmount: () => mounted.unmount(),
  };
}

describe("the machines account", () => {
  it("reads once on mount, once more for any number of changes during a read, and ends on the newest", async () => {
    const server = machinesServer();
    const account = await mountAccount();
    expect(account.shown()).toBe("settled alpha-box");
    expect(server.reads()).toHaveLength(1);

    server.hold();
    await account.changed();
    expect(server.reads()).toHaveLength(2);
    // The machine came back while that read was in flight: the server says so three times.
    server.lists.alpha = machineList("alpha-box-2");
    await account.changed();
    await account.changed();
    await account.changed();
    expect(server.reads()).toHaveLength(2);

    await server.release();
    expect(server.reads()).toHaveLength(3);
    expect(account.shown()).toBe("settled alpha-box-2");
  });

  it("drops a late answer about the Project the user left; the new Project's machines stand", async () => {
    const server = machinesServer();
    const account = await mountAccount();
    expect(account.shown()).toBe("settled alpha-box");

    server.hold();
    await account.changed();
    await account.switchTo("beta");
    // Nothing of alpha's is offered as beta's while beta's own list is on its way.
    expect(account.shown()).toBe("waiting —");

    // Beta's list arrives first; alpha's, asked earlier, arrives after it and must not win.
    await server.release("beta");
    expect(account.shown()).toBe("settled beta-box");
    await server.release("alpha");
    expect(server.reads("beta")).toHaveLength(1);
    expect(account.shown()).toBe("settled beta-box");
  });

  it("keeps the last list when a read fails, says why with its report, and settles", async () => {
    const server = machinesServer();
    const account = await mountAccount();
    server.refuse();
    await account.changed();
    expect(account.shown()).toBe("settled alpha-box The machine list could not be read. [Report]");
  });

  it("reads nothing for a member, and is settled at once", async () => {
    const server = machinesServer(MEMBER_ME);
    const account = await mountAccount();
    await account.changed();
    expect(server.reads()).toEqual([]);
    expect(account.shown()).toBe("settled —");
    // No read is made, so no list was read: the inventory is never authoritative for a member.
    expect(account.seam({ userId: "admin", projectId: "alpha" }).listRead).toBe(false);
  });

  it("takes the list a request already brought without reading again", async () => {
    const server = machinesServer();
    const account = await mountAccount();
    await account.accept(machineList("installed-box"));
    expect(account.shown()).toBe("settled installed-box");
    expect(server.reads()).toHaveLength(1);
  });

  it("shows nothing of the Project left, and reads none of its machines under the next one, while the new fleet is pending", async () => {
    const server = machinesServer();
    const account = await mountAccountWithFleetReader();
    expect(account.fleetShown()).toBe("settled alpha-box");

    // Beta's own list is on its way: the reader beside the provider renders first, under beta.
    server.hold();
    await account.switchTo("beta");
    // Nothing of alpha's fleet is offered under beta — no machine metadata, not even the
    // settled word a surface waits on to decide "no machines".
    expect(account.fleetShown()).toBe("waiting —");
    // …and the fleet readers queued nothing: no read pairs beta with an alpha machine (which
    // would ask alpha's server for beta's Agents, and record alpha's Agents under beta).
    expect(
      server
        .reads()
        .some((r) => r.machine === "alpha-box-id" && r.path === "/api/projects/beta/agents"),
    ).toBe(false);
    expect(server.reads("beta")).toHaveLength(1);

    await server.release("beta");
    expect(account.fleetShown()).toBe("settled beta-box");
  });

  it("publishes the projection for its own scope only, and clears it on unmount", async () => {
    const server = machinesServer();
    const account = await mountAccount();
    const own = { userId: "admin", projectId: "alpha" as string | null };
    const other = { userId: "admin", projectId: "beta" };
    // The account is readable for the scope it was read for — and for no other, whose reader
    // sees the empty account at once, never alpha's fleet.
    expect(account.shown()).toBe("settled alpha-box");
    expect(account.seam(own).machines.map((m) => m.label)).toEqual(["alpha-box"]);
    expect(account.seam(other).machines).toEqual([]);
    expect(account.seam(other).settled).toBe(false);

    // Unmounting the provider clears what it published: a late re-mount starts from nothing.
    await account.unmount();
    expect(account.seam(own).machines).toEqual([]);
    expect(account.seam(own).settled).toBe(false);
  });

  it("says when the list itself was read: a failed read settles, but is no inventory", async () => {
    const server = machinesServer();
    const own = { userId: "admin", projectId: "alpha" as string | null };

    // While the first read is on its way, nothing is known — not settled, no inventory.
    server.hold();
    const account = await mountAccount();
    expect(account.seam(own).settled).toBe(false);
    expect(account.seam(own).listRead).toBe(false);
    await server.release();
    // The read answered with the list: the machines it names are the authoritative inventory.
    expect(account.seam(own).listRead).toBe(true);

    // A read that fails still settles the account (a surface does not wait forever), but the
    // list it could not read says nothing about which machines are gone.
    server.refuse();
    await account.changed();
    expect(account.seam(own).settled).toBe(true);
    expect(account.seam(own).listRead).toBe(false);

    // The next answer restores it (a request that brought the list is an inventory too).
    await account.accept(machineList("installed-box"));
    expect(account.seam(own).listRead).toBe(true);
  });
});
