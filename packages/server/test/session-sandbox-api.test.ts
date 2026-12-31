/**
 * A Session's sandbox policy over the HTTP API: settings seed new Sessions at creation,
 * stay snapshotted across later settings changes, and bound non-admins by the server's settings.
 */
import { describe, expect, it } from "vitest";
import type { SessionSandbox } from "@prismshadow/penguin-library-session";
import { apiClient, createTestApp, loginAdmin, provisionUser } from "./helpers.js";

/** What a server with no sandbox backend mounted says it can enforce: nothing. */
const NO_BACKEND = {
  confinementSupported: false,
  noNetworkSupported: false,
  localNetworkSupported: false,
  maskPathsSupported: false,
  closedTempSupported: false,
  unavailableBackends: [],
};

/** The Sandbox card's presets table as a Session's view carries it with nothing saved. */
const DEFAULT_PRESETS = (
  [
    ["full-access", "Full access", "完全访问", true, "danger-full-access", "allow-all"],
    ["always-ask", "Always ask", "每次询问", true, "danger-full-access", "always-ask"],
    ["workspace-write", "Workspace write", "仅工作区可写", true, "workspace-write", "allow-all"],
    ["read-only", "Read only", "只读", true, "read-only", "allow-all"],
    [
      "workspace-write-ask",
      "Write with ask",
      "仅工作区可写并询问",
      false,
      "workspace-write",
      "always-ask",
    ],
    ["denied-all", "Denied all", "全部拒绝", false, "danger-full-access", "deny-all"],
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
async function ownerProject(id: string) {
  const t = await createTestApp();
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
});
