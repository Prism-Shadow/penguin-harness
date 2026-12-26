/**
 * One end-to-end pass over the terminal HTTP control plane with a real pty, over the real app
 * (the domain's own pieces live next door in library/terminal/test).
 *
 * The control plane promises that each shell is filed under the conversation that
 * opened it (`sessionId`, null for none), which only its own user can change, through PATCH:
 * that label is what keeps one conversation's terminals out of another's dock.
 */
import { sessionRow } from "./fixtures/session.js";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createTestApp, loginAdmin, apiClient, provisionUser } from "./helpers.js";

/** Real ptys only on POSIX — see terminal-stream.test.ts for the Windows CI rationale. */
const describePty = describe.skipIf(process.platform === "win32");

describePty("terminal API", () => {
  /** Polls the capture endpoint until the shell has produced what we are waiting for. */
  async function waitForLine(
    read: () => Promise<string[]>,
    match: RegExp,
    timeoutMs = 15000,
  ): Promise<string[]> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const lines = await read();
      if (lines.some((line) => match.test(line))) return lines;
      if (Date.now() > deadline)
        throw new Error(`Timed out waiting for ${match}; got: ${lines.join("|")}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  it("creates, drives, captures and kills a terminal", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);

      const created = await api.post("/api/terminals", { cwd: "~", cols: 80, rows: 24 });
      expect(created.status).toBe(201);
      const terminal = (await created.json()) as { id: string; cwd: string; alive: boolean };
      expect(terminal.alive).toBe(true);

      const read = async (): Promise<string[]> => {
        const res = await api.get(`/api/terminals/${terminal.id}/capture`);
        return ((await res.json()) as { lines: string[] }).lines;
      };

      await api.post(`/api/terminals/${terminal.id}/keys`, {
        keys: "echo penguin-terminal-ok",
        literal: true,
      });
      await api.post(`/api/terminals/${terminal.id}/keys`, { keys: "Enter" });
      const lines = await waitForLine(read, /^penguin-terminal-ok$/);
      expect(lines.some((line) => line === "penguin-terminal-ok")).toBe(true);

      const listed = await api.get("/api/terminals");
      expect(((await listed.json()) as { terminals: unknown[] }).terminals).toHaveLength(1);

      expect((await api.delete(`/api/terminals/${terminal.id}`)).status).toBe(204);
    } finally {
      await t.cleanup();
    }
  });

  it("does not expose one user's terminal to another", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const adminApi = apiClient(t.app, admin.cookie);
      const created = await adminApi.post("/api/terminals", { cwd: "~" });
      const terminal = (await created.json()) as { id: string };

      const other = await provisionUser(t.app, "someoneelse");
      const otherApi = apiClient(t.app, other.cookie);

      // 404, not 403: a terminal id belonging to someone else must not be confirmable.
      expect((await otherApi.get(`/api/terminals/${terminal.id}`)).status).toBe(404);
      expect(
        ((await (await otherApi.get("/api/terminals")).json()) as { terminals: unknown[] })
          .terminals,
      ).toHaveLength(0);
    } finally {
      await t.cleanup();
    }
  });

  it("counts and closes only the selected child Session's live PTYs", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);
      const project = "default_project";
      const parent = "test-resource-parent";
      const child = "test-resource-child";
      t.deps.sessionsRepo.insert(sessionRow(parent));
      t.deps.sessionsRepo.insert(sessionRow(child));
      t.deps.sessionsRepo.setListing([child], "archived", new Date().toISOString());
      t.deps.sessionSources.set(child, "subagent");
      const path = `/api/terminals/projects/${project}/session-resources`;
      expect(await (await api.get(path)).json()).toEqual({ counts: {} });
      const start = async (sessionId: string) => {
        const result = await api.post("/api/terminals", { sessionId, cwd: t.root });
        expect(result.status).toBe(201);
        return ((await result.json()) as { id: string }).id;
      };
      const kept = await start(parent);
      await start(child);
      expect(await (await api.get(path)).json()).toEqual({ counts: { [parent]: 1, [child]: 1 } });
      expect(
        await (
          await api.post(path + "/close", { sessionIds: [child, child, "not-a-session"] })
        ).json(),
      ).toEqual({
        results: [
          { sessionId: child, closed: 1 },
          { sessionId: "not-a-session", closed: 0, error: "session_not_found" },
        ],
      });
      expect(await (await api.get(path)).json()).toEqual({ counts: { [parent]: 1 } });
      expect(await (await api.post(path + "/close", { sessionIds: [child] })).json()).toEqual({
        results: [{ sessionId: child, closed: 0 }],
      });
      expect((await api.get(`/api/terminals/${kept}`)).status).toBe(200);
      expect(t.deps.sessionsRepo.findById(child)?.archivedAt).toBeTruthy();
    } finally {
      await t.cleanup();
    }
  });

  it("requires Project membership and only manages the caller's shells within shared Sessions", async () => {
    const t = await createTestApp();
    try {
      const owner = apiClient(t.app, (await provisionUser(t.app, "pty_owner")).cookie);
      const member = apiClient(t.app, (await provisionUser(t.app, "pty_member")).cookie);
      const projectId = "pty_owner-shared";
      expect((await owner.post("/api/projects", { projectId, name: "Shared" })).status).toBe(201);
      const sessionId = "shared-shell-room";
      t.deps.sessionsRepo.insert(sessionRow(sessionId, { projectId }));
      const path = `/api/terminals/projects/${projectId}/session-resources`;
      const options = { sessionId, cwd: t.root };
      expect((await owner.post("/api/terminals", options)).status).toBe(201);
      expect((await member.get(path)).status).toBe(404);
      expect((await member.post("/api/terminals", options)).status).toBe(404);
      expect((await member.post(path + "/close", { sessionIds: [sessionId] })).status).toBe(404);
      expect(
        (await owner.post(`/api/projects/${projectId}/members`, { userId: "pty_member" })).ok,
      ).toBe(true);
      expect(await (await member.get(path)).json()).toEqual({ counts: {} });
      expect((await member.post("/api/terminals", options)).status).toBe(201);
      expect(
        await (await member.post(path + "/close", { sessionIds: [sessionId] })).json(),
      ).toEqual({ results: [{ sessionId, closed: 1 }] });
      expect(await (await owner.get(path)).json()).toEqual({ counts: { [sessionId]: 1 } });
    } finally {
      await t.cleanup();
    }
  });

  it("opens a Session's first shell once across clients and reuses it at the limit", async () => {
    const t = await createTestApp();
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const project = "/api/terminals/projects/default_project/session-resources";
      for (const id of ["first-room", "second-room"]) {
        t.deps.sessionsRepo.insert(sessionRow(id, { workspace: t.root }));
      }
      expect((await api.put("/api/admin/settings", { terminalMaxOpen: 1 })).status).toBe(200);
      expect(await (await api.get(project)).json()).toEqual({ counts: {} });
      const open = (room: string) => api.post(project + "/" + room + "/open", {});
      const replies = await Promise.all([open("first-room"), open("first-room")]);
      expect(replies.map((res) => res.status)).toEqual([200, 200]);
      const [first, again] = await Promise.all(
        replies.map(
          async (res) => (await res.json()) as { id: string; cwd: string; sessionId: string },
        ),
      );
      expect(first).toMatchObject({ cwd: await fs.realpath(t.root), sessionId: "first-room" });
      expect(again!.id).toBe(first!.id);
      expect((await open("second-room")).status).toBe(429);
      expect((await open("missing")).status).toBe(404);
      expect(
        (await api.post(project.replace("default_project", "other") + "/first-room/open", {}))
          .status,
      ).toBe(404);
      expect(
        await (await api.post(project + "/close", { sessionIds: ["first-room"] })).json(),
      ).toEqual({
        results: [{ sessionId: "first-room", closed: 1 }],
      });
      expect((await open("second-room")).status).toBe(200);
      expect(await (await api.get(project)).json()).toEqual({ counts: { "second-room": 1 } });
    } finally {
      await t.cleanup();
    }
  });

  it("reaps session-scoped Dock terminals on Session, archived-batch, Agent, and Project delete while keeping unrelated terminals alive", async () => {
    const t = await createTestApp();
    try {
      const { provisionUser } = await import("./helpers.js");
      const adminApi = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const api = apiClient(t.app, (await provisionUser(t.app, "pty_reaper")).cookie);
      expect((await adminApi.put("/api/admin/settings", { terminalMaxOpen: 6 })).status).toBe(200);
      const projectId = "pty_reaper-reap";
      const keepProjectId = "pty_reaper-keep";
      expect((await api.post("/api/projects", { projectId, name: "Reap Project" })).status).toBe(
        201,
      );
      expect(
        (await api.post("/api/projects", { projectId: keepProjectId, name: "Keep Project" }))
          .status,
      ).toBe(201);
      const agentId = "agent_reap";
      expect(
        (await api.post(`/api/projects/${projectId}/agents`, { agentId, name: "Reap Agent" }))
          .status,
      ).toBe(201);

      const directSessionId = "sess-direct-reap";
      const archivedSessionId = "sess-archived-reap";
      const agentSessionId = "sess-agent_reap";
      const projectSessionId = "sess-proj-reap";
      const otherProjectSessionId = "sess-other-keep";
      t.deps.sessionsRepo.insert(
        sessionRow(directSessionId, { projectId, agentId: "default_agent", workspace: t.root }),
      );
      t.deps.sessionsRepo.insert(
        sessionRow(archivedSessionId, { projectId, agentId: "default_agent", workspace: t.root }),
      );
      t.deps.sessionsRepo.setListing([archivedSessionId], "archived", new Date().toISOString());
      t.deps.sessionsRepo.insert(
        sessionRow(agentSessionId, { projectId, agentId, workspace: t.root }),
      );
      t.deps.sessionsRepo.insert(
        sessionRow(projectSessionId, { projectId, agentId: "default_agent", workspace: t.root }),
      );
      t.deps.sessionsRepo.insert(
        sessionRow(otherProjectSessionId, { projectId: keepProjectId, workspace: t.root }),
      );

      const openTerminal = async (sessionId?: string) => {
        const res = await api.post("/api/terminals", {
          cwd: t.root,
          shell: "/bin/sh",
          ...(sessionId !== undefined ? { sessionId } : {}),
        });
        expect(res.status).toBe(201);
        return ((await res.json()) as { id: string }).id;
      };
      const freeId = await openTerminal();
      const otherId = await openTerminal(otherProjectSessionId);
      const directId = await openTerminal(directSessionId);
      const archivedId = await openTerminal(archivedSessionId);
      const agentTermId = await openTerminal(agentSessionId);
      const projectTermId = await openTerminal(projectSessionId);
      // User is now at the configured cap of 6 live terminals.
      expect((await api.post("/api/terminals", { cwd: t.root, shell: "/bin/sh" })).status).toBe(
        429,
      );

      // Direct Session delete reaps its Dock terminal and frees its quota slot immediately.
      expect((await api.delete(`/api/sessions/${directSessionId}`)).status).toBe(204);
      expect((await api.get(`/api/terminals/${directId}`)).status).toBe(404);
      const afterDirect = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(afterDirect.terminals.map((x) => x.id).sort()).toEqual(
        [freeId, otherId, archivedId, agentTermId, projectTermId].sort(),
      );

      // Archived-sessions batch delete shares deleteSessionTree and reaps its Dock terminal.
      expect(
        (await api.post("/api/me/archived-sessions/delete", { sessionIds: [archivedSessionId] }))
          .status,
      ).toBe(200);
      expect((await api.get(`/api/terminals/${archivedId}`)).status).toBe(404);
      const afterArchived = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(afterArchived.terminals.map((x) => x.id).sort()).toEqual(
        [freeId, otherId, agentTermId, projectTermId].sort(),
      );

      // Deleting the Agent reaps its session's Dock terminal, leaving other terminals untouched.
      expect((await api.delete(`/api/projects/${projectId}/agents/${agentId}`)).status).toBe(202);
      expect((await api.get(`/api/terminals/${agentTermId}`)).status).toBe(404);
      const afterAgent = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(afterAgent.terminals.map((x) => x.id).sort()).toEqual(
        [freeId, otherId, projectTermId].sort(),
      );

      // Deleting the Project reaps all remaining session terminals in that Project, keeping free and other-Project terminals alive.
      expect((await api.delete(`/api/projects/${projectId}`)).status).toBe(204);
      expect((await api.get(`/api/terminals/${projectTermId}`)).status).toBe(404);
      const afterProject = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string; alive: boolean }>;
      };
      expect(afterProject.terminals.map((x) => x.id).sort()).toEqual([freeId, otherId].sort());
      expect(afterProject.terminals.every((x) => x.alive)).toBe(true);
      // Freed slots allow opening a new terminal again.
      const replacementId = await openTerminal();
      expect((await api.get(`/api/terminals/${replacementId}`)).status).toBe(200);
    } finally {
      await t.cleanup();
    }
  });

  it("refuses a pending scoped terminal open when its Session is deleted during resolveCwd", async () => {
    const t = await createTestApp();
    const realRealpath = fs.realpath.bind(fs);
    let spy: ReturnType<typeof vi.spyOn> | null = null;
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const openRaceId = "sess-race-open";
      const createRaceId = "sess-race-create";
      t.deps.sessionsRepo.insert(sessionRow(openRaceId, { workspace: t.root }));
      t.deps.sessionsRepo.insert(sessionRow(createRaceId, { workspace: t.root }));

      // Pause both scoped opens inside `resolveCwd` while DELETE commits and sweeps `disposeBySession`.
      let entered = 0;
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      let bothEntered!: () => void;
      const allEntered = new Promise<void>((resolve) => {
        bothEntered = resolve;
      });
      spy = vi.spyOn(fs, "realpath").mockImplementation(async (...args) => {
        if (String(args[0]) === t.root && entered < 2) {
          entered += 1;
          if (entered === 2) bothEntered();
          await gate;
        }
        return realRealpath(...args);
      });

      const openReq = api.post(
        `/api/terminals/projects/default_project/session-resources/${openRaceId}/open`,
        {},
      );
      const createReq = api.post("/api/terminals", {
        cwd: t.root,
        shell: "/bin/sh",
        sessionId: createRaceId,
      });
      await allEntered;

      expect((await api.delete(`/api/sessions/${openRaceId}`)).status).toBe(204);
      expect((await api.delete(`/api/sessions/${createRaceId}`)).status).toBe(204);
      releaseGate();

      const [openRes, createRes] = await Promise.all([openReq, createReq]);
      expect(openRes.status).toBe(404);
      expect(createRes.status).toBe(404);
      const listed = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(listed.terminals).toEqual([]);
    } finally {
      spy?.mockRestore();
      await t.cleanup();
    }
  });

  it("counts concurrent shell creation per user, keeps live shells after lowering the cap and releases the slot on exit", async () => {
    const t = await createTestApp();
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      expect((await api.put("/api/admin/settings", { terminalMaxOpen: 2 })).status).toBe(200);
      const start = () => api.post("/api/terminals", { cwd: t.root });
      const attempts = await Promise.all([start(), start(), start()]);
      expect(attempts.map((r) => r.status).sort()).toEqual([201, 201, 429]);
      const ids = await Promise.all(
        attempts
          .filter((r) => r.status === 201)
          .map(async (r) => ((await r.json()) as { id: string }).id),
      );
      expect((await api.put("/api/admin/settings", { terminalMaxOpen: 1 })).status).toBe(200);
      const alive = async () =>
        (
          (await (await api.get("/api/terminals")).json()) as { terminals: { alive: boolean }[] }
        ).terminals.filter((pty) => pty.alive).length;
      expect(await alive()).toBe(2);
      expect((await start()).status).toBe(429);
      const other = apiClient(t.app, (await provisionUser(t.app, "other_pty")).cookie);
      expect((await other.post("/api/terminals", { cwd: t.root })).status).toBe(201);
      for (const id of ids) expect((await api.delete(`/api/terminals/${id}`)).status).toBe(204);
      await vi.waitFor(async () => expect(await alive()).toBe(0), { timeout: 10_000 });
      expect((await start()).status).toBe(201);
    } finally {
      await t.cleanup();
    }
  });

  it("files a shell under the conversation that opened it, and only its user can refile it", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);
      type Info = { id: string; sessionId: string | null };
      for (const id of ["session-a", "session-b"]) t.deps.sessionsRepo.insert(sessionRow(id));
      expect((await api.post("/api/terminals", { sessionId: "missing" })).status).toBe(404);

      const owned = (await (
        await api.post("/api/terminals", { cwd: "~", sessionId: "session-a" })
      ).json()) as Info;
      const loose = (await (await api.post("/api/terminals", { cwd: "~" })).json()) as Info;
      expect(owned.sessionId).toBe("session-a");
      expect(loose.sessionId).toBeNull();
      const listed = (await (await api.get("/api/terminals")).json()) as { terminals: Info[] };
      expect(listed.terminals.map((terminal) => terminal.sessionId)).toEqual(["session-a", null]);

      // A self-healed conversation id takes its shells along.
      const moved = await api.patch(`/api/terminals/${owned.id}`, { sessionId: "session-b" });
      expect(moved.status).toBe(200);
      expect(((await moved.json()) as Info).sessionId).toBe("session-b");
      expect(((await (await api.get(`/api/terminals/${owned.id}`)).json()) as Info).sessionId).toBe(
        "session-b",
      );

      // Neither a body that names no conversation nor a malformed one refiles anything.
      expect((await api.patch(`/api/terminals/${owned.id}`, {})).status).toBe(400);
      expect((await api.patch(`/api/terminals/${owned.id}`, { sessionId: 7 })).status).toBe(400);
      expect((await api.post("/api/terminals", { cwd: "~", sessionId: "" })).status).toBe(400);

      // Another user cannot even confirm the shell exists, let alone take it.
      const other = await provisionUser(t.app, "someoneelse");
      const otherApi = apiClient(t.app, other.cookie);
      expect(
        (await otherApi.patch(`/api/terminals/${owned.id}`, { sessionId: "session-x" })).status,
      ).toBe(404);
      expect(((await (await api.get(`/api/terminals/${owned.id}`)).json()) as Info).sessionId).toBe(
        "session-b",
      );
    } finally {
      await t.cleanup();
    }
  });

  it("rejects a working directory that does not exist", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const res = await apiClient(t.app, admin.cookie).post("/api/terminals", {
        cwd: "/definitely/not/a/directory",
      });

      expect(res.status).toBe(400);
    } finally {
      await t.cleanup();
    }
  });

  it("rejects a relative working directory instead of resolving it against the server", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);

      // "." exists relative to the server process cwd — which is exactly why it must not
      // be accepted: the caller has no idea where the server was started from.
      for (const cwd of [".", "relative/dir", "./tmp"]) {
        const res = await api.post("/api/terminals", { cwd });
        expect(res.status, `cwd=${cwd}`).toBe(400);
      }
    } finally {
      await t.cleanup();
    }
  });

  it("rejects a working directory that is a file, not a directory", async () => {
    const t = await createTestApp();
    try {
      const file = path.join(t.root, "a-file.txt");
      await fs.writeFile(file, "not a dir");
      const admin = await loginAdmin(t.app);
      const res = await apiClient(t.app, admin.cookie).post("/api/terminals", { cwd: file });

      expect(res.status).toBe(400);
    } finally {
      await t.cleanup();
    }
  });
});
