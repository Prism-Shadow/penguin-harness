/**
 * A Session's sandbox policy over the HTTP API: settings seed new Sessions at creation,
 * stay snapshotted across later settings changes, and bound non-admins by the server's settings.
 */
import { describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { SandboxPolicy } from "@prismshadow/penguin-core/plugin";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { SessionEnv } from "@prismshadow/penguin-library-platform/session-manager";
import type { SandboxService } from "@prismshadow/penguin-library-sandbox/service";
import type { SessionSandbox } from "@prismshadow/penguin-library-session";
import { apiClient, createTestApp, loginAdmin, provisionUser } from "./helpers.js";
import type { TestAppOptions } from "./helpers.js";

/** What a server with no sandbox backend mounted says it can enforce: nothing. */
const NO_BACKEND = {
  confinementSupported: false,
  noNetworkSupported: false,
  localNetworkSupported: false,
  maskPathsSupported: false,
  unavailableBackends: [],
};

/** The Sandbox card's presets table as a Session's view carries it with nothing saved. */
const DEFAULT_PRESETS = (
  [
    ["full-access", "Full Access", "完全访问", true, "danger-full-access", "allow-all"],
    ["always-ask", "Always Ask", "每次询问", true, "danger-full-access", "always-ask"],
    ["workspace-write", "Workspace Write", "仅工作区可写", true, "workspace-write", "allow-all"],
    ["read-only", "Read Only", "只读", true, "read-only", "allow-all"],
    [
      "workspace-write-ask",
      "Workspace Write with Ask",
      "仅工作区可写并询问",
      false,
      "workspace-write",
      "always-ask",
    ],
    ["denied-all", "Denied All", "全部拒绝", false, "danger-full-access", "deny-all"],
  ] as const
).map(([id, name, nameZh, enabled, mode, approvalMode]) => ({
  id,
  name,
  nameZh,
  enabled,
  mode,
  network: "open",
  approvalMode,
}));

/** Served beside a policy on a server with no backend: the presets, and the switch on. */
const SERVED = { ...NO_BACKEND, presets: DEFAULT_PRESETS, switchOn: true };

type ApiSession = { sessionId: string; approvalMode: string; sandbox: SessionSandbox };

/** A fresh app, an admin, and an owner's Project with a model, to create Sessions in. */
async function ownerProject(id: string, options?: TestAppOptions) {
  const t = await createTestApp(options);
  const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  const owner = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
  const projectId = (
    (await (await owner.post("/api/projects", { projectId: id, name: "project" })).json()) as {
      project: { projectId: string };
    }
  ).project.projectId;
  await owner.put(`/api/projects/${projectId}/models`, {
    defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
    models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6", contextWindow: 128000 }],
  });
  const body = async (res: Response) => ((await res.json()) as { session: ApiSession }).session;
  return {
    t,
    admin,
    owner,
    projectId,
    body,
    settings: (values: Record<string, unknown>) =>
      admin.put("/api/admin/plugin-config", { name: "sandbox", values }),
    post: (sandbox?: unknown) =>
      owner.post(
        `/api/projects/${projectId}/agents/default_agent/sessions`,
        sandbox ? { sandbox } : {},
      ),
    create: async () =>
      body(await owner.post(`/api/projects/${projectId}/agents/default_agent/sessions`, {})),
    read: async (sessionId: string) => body(await owner.get(`/api/sessions/${sessionId}`)),
    defaults: async () =>
      (
        (await (await owner.get(`/api/projects/${projectId}/chat-defaults`)).json()) as {
          sandbox: SessionSandbox;
        }
      ).sandbox,
  };
}

describe("the API: settings seed new Sessions, and never reach existing ones", () => {
  it("snapshots at creation, keeps the snapshot across a settings change, and bounds non-admins", async () => {
    const { t, owner, settings, post, create, read, body } = await ownerProject("owner-sandbox");
    try {
      const served = (mode: string, network: string) => ({
        mode,
        network,
        ...SERVED,
        presets: expect.any(Array),
      });
      // A new Session starts from the default preset, here remapped to cut the network.
      const remap = {
        enabled: true,
        defaultPreset: "workspace-write",
        presets: { "workspace-write": { network: "none" } },
      };
      expect((await settings(remap)).status).toBe(200);
      const first = await create();
      expect(first.sandbox).toEqual(served("workspace-write", "none"));

      // The settings change: a new Session starts from it, the existing one does not move.
      expect((await settings({ defaultPreset: "read-only" })).status).toBe(200);
      expect((await read(first.sessionId)).sandbox).toEqual(served("workspace-write", "none"));
      const second = await create();
      expect(second.sandbox).toEqual(served("read-only", "open"));

      // A non-admin tightens freely, and may not loosen past the settings.
      const patch = (id: string, mode: string) =>
        owner.patch(`/api/sessions/${id}`, { sandbox: { mode } });
      const tightened = await patch(first.sessionId, "read-only");
      expect((await body(tightened)).sandbox).toEqual(served("read-only", "none"));
      const loosened = await patch(second.sessionId, "danger-full-access");
      expect(loosened.status).toBe(403);
      expect(await loosened.json()).toMatchObject({ error: { code: "sandbox_forbidden" } });
      expect((await post({ mode: "workspace-write" })).status).toBe(403);
      expect((await post({ mode: "nope" })).status).toBe(400);
    } finally {
      await t.cleanup();
    }
  });

  it("carries the Sandbox card's presets, read back after a save, and says when the policy is advanced", async () => {
    const { t, settings, create, read, defaults } = await ownerProject("owner-presets");
    try {
      const first = await create();
      expect(first.sandbox.presets).toEqual(DEFAULT_PRESETS);
      expect(first.sandbox.advanced).toBeUndefined();

      // The table names levels, it is not part of a Session's policy: a save reaches existing ones.
      const edits = {
        "read-only": { name: "Look only", network: "none" },
        "denied-all": { enabled: true },
      };
      expect((await settings({ presets: edits })).status).toBe(200);
      const presets = (await read(first.sessionId)).sandbox.presets!;
      expect(presets.map((p) => p.id)).toEqual(DEFAULT_PRESETS.map((p) => p.id));
      // A saved row reads without its shipped Chinese name.
      const readOnly = {
        id: "read-only",
        enabled: true,
        mode: "read-only",
        approvalMode: "allow-all",
      };
      expect(presets[3]).toEqual({ ...readOnly, name: "Look only", network: "none" });
      expect(presets[5]?.enabled).toBe(true);
      expect((await defaults()).presets).toEqual(presets);

      // A Session created under masked paths holds what no preset shows.
      await settings({ maskPaths: ["/secret"] });
      expect((await create()).sandbox.advanced).toBe(true);
      expect((await read(first.sessionId)).sandbox.advanced).toBeUndefined();
    } finally {
      await t.cleanup();
    }
  });

  it("a refused pick stores nothing: not the sandbox, nor the title or approval mode beside it", async () => {
    const { t, owner, settings, create } = await ownerProject("owner-refused");
    try {
      await settings({ enabled: true, defaultPreset: "workspace-write-ask" });
      const created = await create();
      const confined = {
        approvalMode: "always-ask",
        sandbox: { mode: "workspace-write", network: "open" },
      };
      expect(created).toMatchObject(confined);
      const before = t.deps.sessionsRepo.findById(created.sessionId);
      const cases = [
        // Past the server's settings for a non-admin.
        [
          {
            title: "Renamed",
            approvalMode: "allow-all",
            sandbox: { mode: "danger-full-access", network: "open" },
          },
          403,
          "sandbox_forbidden",
        ],
        // A level this server cannot enforce.
        [{ approvalMode: "allow-all", sandbox: { network: "local" } }, 400, "sandbox_unsupported"],
      ] as const;
      for (const [patch, status, code] of cases) {
        const res = await owner.patch(`/api/sessions/${created.sessionId}`, patch);
        expect(res.status).toBe(status);
        expect(await res.json()).toMatchObject({ error: { code } });
        expect(t.deps.sessionsRepo.findById(created.sessionId)).toEqual(before);
      }
    } finally {
      await t.cleanup();
    }
  });

  it("an approval-mode change alone leaves the policy unchecked and untouched", async () => {
    const { t, owner, create, body } = await ownerProject("owner-modeonly");
    try {
      const id = (await create()).sessionId;
      // Localhost-only networking no backend here enforces (picked while one was installed).
      const held = {
        ...t.deps.sessionService.sandboxOf(t.deps.sessionsRepo.findById(id)!),
        network: "local" as const,
      };
      t.deps.sessionService.updateSandbox(id, held);
      const res = await owner.patch(`/api/sessions/${id}`, { approvalMode: "read-only" });
      expect(res.status, await res.clone().text()).toBe(200);
      expect(await body(res)).toMatchObject({
        approvalMode: "read-only",
        sandbox: { network: "local" },
      });
      expect(t.deps.sessionsRepo.findById(id)!.sandbox).toEqual(held);
    } finally {
      await t.cleanup();
    }
  });

  it("marks the presets wider than the server's settings as above the ceiling", async () => {
    const { t, owner, settings, create, read, defaults } = await ownerProject("owner-ceiling");
    try {
      const aboveIds = (sandbox: SessionSandbox) =>
        (sandbox.presets ?? []).filter((p) => p.aboveCeiling === true).map((p) => p.id);
      // On, from Workspace Write: the presets whose file mode is Off are above it.
      expect((await settings({ enabled: true })).status).toBe(200);
      const created = await create();
      const above = ["full-access", "always-ask", "denied-all"];
      expect(aboveIds(created.sandbox)).toEqual(above);
      expect(aboveIds(await defaults())).toEqual(above);
      // The mark is the refusal's own comparison: a marked row is refused, an unmarked one is not.
      const pick = (mode: string) =>
        owner.patch(`/api/sessions/${created.sessionId}`, { sandbox: { mode, network: "open" } });
      expect((await pick("danger-full-access")).status).toBe(403);
      expect((await pick("read-only")).status).toBe(200);

      // Off: the server's settings confine nothing, so no row is above them.
      expect((await settings({ enabled: false })).status).toBe(200);
      const after = (await read(created.sessionId)).sandbox;
      expect(after.presets).toHaveLength(DEFAULT_PRESETS.length);
      expect(aboveIds(after)).toEqual([]);
    } finally {
      await t.cleanup();
    }
  });

  const recordingPlugins = (seen: SandboxPolicy[]) => {
    const host = new PluginHost();
    host.use({
      specifier: "recording-sandbox",
      replaces: [],
      modules: [
        {
          manifest: parseManifest({
            name: "RecordingSandbox",
            requires: {},
            provides: {},
            contributes: {
              "SandboxModule.providers": [
                {
                  id: "rec.provider",
                  name: "recording",
                  dimensions: ["fs-write", "network", "mask-paths", "closed-temp"],
                },
              ],
            },
            children: [],
          }),
          create: () => ({
            api: {},
            bind: {
              "rec.provider": {
                dimensions: ["fs-write", "network", "mask-paths", "closed-temp"],
                confine(argv: readonly string[], policy: SandboxPolicy) {
                  seen.push(policy);
                  return {
                    argv: ["rec", ...argv],
                    enforcement: "full" as const,
                    denialSignatures: [],
                    runnerFailureRules: [],
                  };
                },
              },
            },
          }),
        },
      ],
    });
    return host;
  };

  const insertMinimalRow = (
    t: Awaited<ReturnType<typeof createTestApp>>,
    sessionId: string,
    projectId: string,
    client: "cli" | "web",
  ) =>
    t.deps.sessionsRepo.insert({
      sessionId,
      projectId,
      agentId: "default_agent",
      provider: "anthropic",
      modelId: "claude-sonnet-4-6",
      workspace: "/w",
      approvalMode: "allow-all",
      title: null,
      client,
      hasTrace: false,
      lastActiveAt: "2026-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    });

  it("keeps corrupt snapshots discoverable to authorized callers without running or hiding healthy siblings", async () => {
    const seen: SandboxPolicy[] = [];
    const { t, owner, projectId, settings, create } = await ownerProject("owner-corrupt", {
      plugins: recordingPlugins(seen),
    });
    try {
      await t.deps.tree.api<SandboxService>("SandboxModule", "sandbox").whenReady();
      expect((await settings({ enabled: true, defaultPreset: "read-only" })).status).toBe(200);
      const healthy = await create();
      insertMinimalRow(t, "corrupt-sandbox", projectId, "web");
      t.deps.db
        .prepare("UPDATE sessions SET sandbox = ? WHERE session_id = ?")
        .run("{bad", "corrupt-sandbox");

      const listRes = await owner.get(`/api/projects/${projectId}/agents/default_agent/sessions`);
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as { sessions: Array<{ sessionId: string; sandbox: SessionSandbox | null }> };
      expect(listBody.sessions.find((s) => s.sessionId === healthy.sessionId)?.sandbox).toMatchObject({
        mode: "read-only",
      });
      expect(listBody.sessions.find((s) => s.sessionId === "corrupt-sandbox")?.sandbox).toBeNull();

      // Single ordinary cursor stream: corrupt row occupies its own page and advances cleanly.
      t.deps.db
        .prepare("UPDATE sessions SET last_active_at = ? WHERE session_id = ?")
        .run("2099-01-01T00:00:00.000Z", "corrupt-sandbox");
      const page1Url = `/api/projects/${projectId}/agents/default_agent/sessions?order=activity&limit=1`;
      const p1 = (await (await owner.get(page1Url)).json()) as typeof listBody;
      expect(p1.sessions.map((s) => s.sessionId)).toEqual(["corrupt-sandbox"]);
      expect(p1.sessions[0]?.sandbox).toBeNull();
      const p2 = (
        await (
          await owner.get(`${page1Url}&before=2099-01-01T00:00:00.000Z,corrupt-sandbox`)
        ).json()
      ) as typeof listBody;
      expect(p2.sessions.map((s) => s.sessionId)).toEqual([healthy.sessionId]);

      const batchRes = await owner.post(`/api/projects/${projectId}/sessions/batch`, {
        requests: [{ agentId: "default_agent", limit: 20, order: "activity" }],
      });
      expect(batchRes.status).toBe(200);
      const batchRows = ((await batchRes.json()) as { results: Array<typeof listBody> }).results[0]!.sessions;
      expect(batchRows.map((s) => s.sessionId)).toEqual(["corrupt-sandbox", healthy.sessionId]);

      const outsider = apiClient(t.app, (await provisionUser(t.app, "outsider")).cookie);
      expect((await outsider.get("/api/sessions/corrupt-sandbox")).status).toBe(404);
      expect(
        (await outsider.get(`/api/projects/${projectId}/agents/default_agent/sessions`)).status,
      ).toBe(404);
      expect(
        (
          await outsider.post(`/api/projects/${projectId}/sessions/batch`, {
            requests: [{ agentId: "default_agent", limit: 20 }],
          })
        ).status,
      ).toBe(404);
      expect(
        (await outsider.get(`/api/me/archived-sessions/groups?projectId=${projectId}`)).status,
      ).toBe(404);
      expect(
        (
          await outsider.get(
            `/api/me/archived-sessions?projectId=${projectId}&workspace=${encodeURIComponent("/w")}&limit=10`,
          )
        ).status,
      ).toBe(404);

      for (const res of [
        await owner.get("/api/sessions/corrupt-sandbox"),
        await owner.patch("/api/sessions/corrupt-sandbox", { sandbox: { mode: "read-only" } }),
        await owner.post("/api/sessions/corrupt-sandbox/fork", {
          position: { fileIndex: 1, ordinal: 0 },
        }),
        await owner.post("/api/sessions/corrupt-sandbox/tasks", {
          input: [{ type: "text", text: "hi" }],
        }),
        await owner.post("/api/sessions/corrupt-sandbox/steer", { text: "hi" }),
        await owner.post("/api/sessions/corrupt-sandbox/compact", {}),
        await owner.post("/api/sessions/corrupt-sandbox/switch-model", {
          provider: "anthropic",
          modelId: "claude-sonnet-4-6",
        }),
      ]) {
        expect(res.status).toBe(500);
        expect(await res.json()).toMatchObject({ error: { code: "sandbox_snapshot_invalid" } });
      }

      const confine = (sessionId: string) =>
        t.deps.tree
          .api<SessionEnv>("SessionsModule", "env")
          .confineSpawn({ projectId, agentId: "default_agent", sessionId })!(["echo"], {
          cwd: "/w/sub",
          workspaceDir: "/w",
        });
      expect(() => confine("corrupt-sandbox")).toThrow(/sandbox snapshot/);
      await expect(
        t.deps.manager.startTask("corrupt-sandbox", []),
      ).rejects.toMatchObject({ status: 500, code: "sandbox_snapshot_invalid" });
      // Archive groups report unreadableCount; whole-group Select all skips unreadable rows.
      t.deps.sessionsRepo.setListing(["corrupt-sandbox"], "archived", "2026-01-02T00:00:00.000Z");
      const groupsBody = (await (
        await owner.get(`/api/me/archived-sessions/groups?projectId=${projectId}`)
      ).json()) as { groups: Array<{ count: number; unreadableCount?: number }> };
      expect(groupsBody.groups).toEqual([expect.objectContaining({ count: 1, unreadableCount: 1 })]);
      const archivedPage = (await (
        await owner.get(
          `/api/me/archived-sessions?projectId=${projectId}&workspace=${encodeURIComponent("/w")}&limit=10`,
        )
      ).json()) as typeof listBody;
      expect(archivedPage.sessions[0]).toMatchObject({
        sessionId: "corrupt-sandbox",
        sandbox: null,
      });
      const wholeFilter = {
        filter: { projectId, workspace: "/w", until: "2099-12-31T00:00:00.000Z" },
      };
      expect(await (await owner.post("/api/me/archived-sessions/unarchive", wholeFilter)).json()).toMatchObject({
        done: 0,
      });
      const namedUnarchive = await owner.post("/api/me/archived-sessions/unarchive", {
        sessionIds: ["corrupt-sandbox"],
      });
      expect(namedUnarchive.status).toBe(500);
      expect(await namedUnarchive.json()).toMatchObject({
        error: { code: "sandbox_snapshot_invalid" },
      });
      expect(await (await owner.post("/api/me/archived-sessions/delete", wholeFilter)).json()).toMatchObject({
        done: 0,
      });
      const raw = t.deps.db
        .prepare("SELECT sandbox FROM sessions WHERE session_id = ?")
        .get("corrupt-sandbox") as { sandbox: unknown };
      expect(raw.sandbox).toBe("{bad");
      seen.length = 0;
      expect(confine(healthy.sessionId).argv).toEqual(["rec", "echo"]);
      expect(seen).toEqual([{ mode: "read-only", workspaceRoot: "/w", writableTemp: true }]);

      // Contrast: a real SQL NULL legacy row reads live defaults without writing, then latches on first spawn.
      insertMinimalRow(t, "legacy-null", projectId, "cli");
      expect(t.deps.sessionsRepo.findById("legacy-null")?.sandbox).toBeNull();
      seen.length = 0;
      expect(confine("legacy-null").argv).toEqual(["rec", "echo"]);
      expect(seen).toEqual([{ mode: "read-only", workspaceRoot: "/w", writableTemp: true }]);
      expect(t.deps.sessionsRepo.findById("legacy-null")?.sandbox).toEqual({ mode: "read-only" });
    } finally {
      await t.cleanup();
    }
  });
});
