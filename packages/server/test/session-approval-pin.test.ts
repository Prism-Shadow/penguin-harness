/**
 * The approval mode a Session starts with when its create request names none, in a Project that
 * pins one for new chats (`[default_chat].approval_mode`). The page that prefills from the pin can
 * fail to read it, and the CLI never does, so the server applies it.
 *
 * - Given a pin, when the Web App or the CLI creates a Session naming no mode, the Session starts
 *   with the pin; the same Project without a pin starts it on `allow-all`.
 * - Given a pin, a request that names a mode gets the mode it named, looser or stricter.
 * - Given a request that says what its page showed (`noLooserThan`), a pin made looser since is
 *   held to it, in either half of the permission; one made stricter since is applied.
 * - Given a pin and a default sandbox preset with another mode, the pin wins; without the pin the
 *   preset's mode stands.
 * - Given a page that showed a default under the older name (`shownApprovalMode`) and a default changed since, the
 *   Session starts with the stricter of the two, whether the default is a pin or the preset's; a
 *   mode the request names still wins, and a value that is no mode is refused.
 * - Given a pin, a scheduled run and an organization's Session still start on `allow-all`: nobody
 *   is there to answer. (A workbench's, the Agent API's and a plugin's task are the same, over
 *   their own real paths: workbenches.test.ts, amsp-routes.test.ts, agent-tasks.test.ts.)
 * - Given a Project config that cannot be read, a create naming no mode is refused and leaves no
 *   Session, rather than starting one without the pin. The pin comes from the one read of the
 *   config that core makes for the Session, so there is no second read that could fail alone.
 * - Given a Trace this server has no Session for, the Session adopted from it takes the pin, and so
 *   does one a person imports; one of a Project whose config cannot be read asks, and so does an
 *   organization's, until its runtime gives it the organization's mode
 *   (organizations-routes.test.ts).
 *
 * One app for the file; every case works in a Project of its own.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { projectConfigPath, sessionMeta } from "@prismshadow/penguin-core";
import type { SessionMetaPayload } from "@prismshadow/penguin-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectCreateResponse, SessionCreateResponse } from "../src/api/types.js";
import { uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const MODEL = { provider: "anthropic", modelId: "claude-sonnet-4-6" };
/** What each client sends when nobody chose a mode. */
const NO_MODE = {
  "the Web App": MODEL,
  "`penguin chat`": { client: "cli" },
  "`penguin run`": { client: "cli", source: "cli" },
};

describe("a Project's pinned approval mode", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;
  let projects = 0;
  const agentUrl = () => `/api/projects/${projectId}/agents/default_agent`;

  beforeAll(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, "pin_owner")).cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", { projectId: `pin_owner-p${projects}`, name: "Pinned" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    const models = await owner.put(`/api/projects/${projectId}/models`, {
      defaultModel: MODEL,
      models: [{ ...MODEL, contextWindow: 128000 }],
    });
    expect(models.status).toBe(200);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const pin = async (approvalMode: string) =>
    expect(
      (await owner.put(`/api/projects/${projectId}/chat-defaults`, { approvalMode })).status,
    ).toBe(200);
  /** The mode the server stored for a Session created with `body`. */
  const storedMode = async (body: object) => {
    const res = await owner.post(`${agentUrl()}/sessions`, body);
    expect(res.status).toBe(201);
    const { session } = (await res.json()) as SessionCreateResponse;
    const row = t.deps.sessionsRepo.findById(session.sessionId);
    expect(session.approvalMode).toBe(row?.approvalMode);
    return row?.approvalMode;
  };
  const rows = () => t.deps.sessionsRepo.listByAgent(projectId, "default_agent");

  it.each(Object.entries(NO_MODE))(
    "is what a Session starts with when %s names no mode",
    async (_client, body) => {
      expect(await storedMode(body)).toBe("allow-all");
      await pin("always-ask");
      expect(await storedMode(body)).toBe("always-ask");
    },
  );

  it("gives way to the mode a request names", async () => {
    await pin("always-ask");
    expect(await storedMode({ approvalMode: "allow-all" })).toBe("allow-all");
    await pin("allow-all");
    expect(await storedMode({ approvalMode: "deny-all", client: "cli" })).toBe("deny-all");
  });

  it.each([
    ["allow-all", "always-ask", "always-ask"],
    ["always-ask", "allow-all", "always-ask"],
    ["read-only", "read-only", "read-only"],
  ])(
    "pinned to %s by now, starts no looser than the %s its page showed: %s",
    async (mode, shown, starts) => {
      await pin(mode);
      expect(await storedMode({ noLooserThan: { approvalMode: shown } })).toBe(starts);
    },
  );

  it("starts no looser than the sandbox its page showed", async () => {
    const stored = async (noLooserThan: object) => {
      const res = await owner.post(`${agentUrl()}/sessions`, { ...MODEL, noLooserThan });
      expect(res.status).toBe(201);
      const { session } = (await res.json()) as SessionCreateResponse;
      const { mode, network } = t.deps.sessionsRepo.findById(session.sessionId)!.sandbox!;
      return [mode, network ?? "open"];
    };
    // No sandbox is on by now.
    const shown = { mode: "workspace-write", network: "none" };
    expect(await stored({ sandbox: shown })).toEqual(["workspace-write", "none"]);
    expect(await stored({ sandbox: { network: "none" } })).toEqual(["danger-full-access", "none"]);
    expect(await stored({ sandbox: { mode: "danger-full-access", network: "open" } })).toEqual([
      "danger-full-access",
      "open",
    ]);
  });

  it("refuses a `noLooserThan` it cannot read, rather than ignoring it", async () => {
    for (const noLooserThan of ["always-ask", { approvalMode: "ask" }, { sandbox: {} }]) {
      const res = await owner.post(`${agentUrl()}/sessions`, { ...MODEL, noLooserThan });
      expect(res.status).toBe(400);
    }
    expect(rows()).toEqual([]);
  });

  it("comes before the default sandbox preset's mode, which stands without it", async () => {
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const card = (values: object) =>
      admin.put("/api/admin/plugin-config", { name: "sandbox", values });
    const presets = { "read-only": { approvalMode: "read-only" } };
    expect((await card({ enabled: true, defaultPreset: "read-only", presets })).status).toBe(200);
    try {
      expect(await storedMode({})).toBe("read-only");
      expect(await storedMode({ shownApprovalMode: "allow-all" })).toBe("read-only");
      expect(await storedMode({ shownApprovalMode: "always-ask" })).toBe("always-ask");
      await pin("always-ask");
      expect(await storedMode({})).toBe("always-ask");
    } finally {
      expect((await card({ enabled: false })).status).toBe(200);
    }
  });

  it.each([
    { shown: "always-ask", pinned: "allow-all", starts: "always-ask" },
    { shown: "read-only", pinned: undefined, starts: "read-only" },
    { shown: "allow-all", pinned: "always-ask", starts: "always-ask" },
    { shown: "read-only", pinned: "deny-all", starts: "deny-all" },
  ])(
    "starts on $starts when the page showed $shown and the pin is now $pinned",
    async ({ shown, pinned, starts }) => {
      if (pinned !== undefined) await pin(pinned);
      expect(await storedMode({ shownApprovalMode: shown })).toBe(starts);
      expect(await storedMode({ shownApprovalMode: shown, approvalMode: "allow-all" })).toBe(
        "allow-all",
      );
    },
  );

  it("refuses a shown mode that is none", async () => {
    const res = await owner.post(`${agentUrl()}/sessions`, { shownApprovalMode: "never" });
    expect(res.status).toBe(400);
    expect(rows()).toEqual([]);
  });

  it("does not reach a scheduled run or an organization's Session", async () => {
    await pin("always-ask");
    const at = "2099-01-01T09:00:00.000Z";
    const schedule = { name: "daily", prompt: "Write the report", enabled: true, startAt: at };
    expect((await owner.post(`${agentUrl()}/schedules`, schedule)).status).toBe(201);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(at) });
    await t.deps.scheduler.tickOnce();
    vi.useRealTimers();
    expect(rows().map((r) => r.approvalMode)).toEqual(["allow-all"]);

    // The organization runtime's call, with the mode left out.
    const desk = await t.deps.sessionService.createSession({
      projectId,
      agentId: "default_agent",
      client: "org",
      source: "company",
    });
    expect(desk.approvalMode).toBe("allow-all");
  });

  it("refuses to start a Session naming no mode while what the Project sets cannot be read", async () => {
    await pin("always-ask");
    const file = projectConfigPath(t.root, projectId);
    const written = await fs.readFile(file, "utf8");
    await fs.writeFile(file, "default_chat = [broken\n", "utf8");
    const res = await owner.post(`${agentUrl()}/sessions`, MODEL);
    expect(res.status).toBe(500);
    expect(rows()).toEqual([]);
    await fs.writeFile(file, written, "utf8");
    expect(await storedMode(MODEL)).toBe("always-ask");
  });

  it("comes from the config that core reads for the Session, so no read of its own can fail", async () => {
    await pin("always-ask");
    const asked = vi.spyOn(t.deps.projectConfigService, "getChatDefaults");
    asked.mockRejectedValue(new Error());
    expect(await storedMode(MODEL)).toBe("always-ask");
    expect(asked).not.toHaveBeenCalled();
    asked.mockRestore();
  });

  /** The head of the Trace of a Session no server knows. */
  const head = (sessionId: string, source: SessionMetaPayload["source"]) =>
    sessionMeta({
      session_id: sessionId,
      model_id: MODEL.modelId,
      provider: MODEL.provider,
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/a",
      workspace: "/w",
      source,
    });
  /** Leaves such a Trace on disk, and has the startup sweep adopt it. */
  const adopt = async (source: SessionMetaPayload["source"]) => {
    const sessionId = uniqueSessionId();
    await writeTraceFile(t.root, projectId, "default_agent", sessionId.slice(8, 18), sessionId, 1, [
      head(sessionId, source),
    ]);
    expect(await t.deps.sessionService.adoptUnmanagedTraceSessions()).toBe(1);
    return t.deps.sessionsRepo.findById(sessionId)?.approvalMode;
  };

  /** Has the owner upload such a Trace. */
  const importTrace = async () => {
    const sessionId = uniqueSessionId();
    const content = Buffer.from(`${JSON.stringify(head(sessionId, "user"))}\n`).toString("base64");
    const res = await owner.post(`${agentUrl()}/traces/import`, { dataBase64: content });
    expect(res.status).toBe(200);
    return t.deps.sessionsRepo.findById(sessionId)?.approvalMode;
  };

  it("reaches a Session adopted from its Trace, and one from an imported Trace", async () => {
    expect(await adopt("user")).toBe("allow-all");
    expect(await importTrace()).toBe("allow-all");
    await pin("read-only");
    expect(await adopt("user")).toBe("read-only");
    expect(await importTrace()).toBe("read-only");
  });

  it("is unknown while the Project's config cannot be read: both ask", async () => {
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    await fs.appendFile(file, "\n[default_chat\n");
    expect(await adopt("user")).toBe("always-ask");
    expect(await importTrace()).toBe("always-ask");
  });

  it("is not an organization's: its adopted Session asks", async () => {
    expect(await adopt("company")).toBe("always-ask");
  });
});
