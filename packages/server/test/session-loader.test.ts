/**
 * Integration tests for createCoreSessionLoader (#3/#13): failures recovering a
 * historical Session (Workspace deleted / Model removed from config / Trace
 * missing session_meta) all collapse into HttpError(409, session_unrecoverable),
 * preserving the original core message instead of bubbling up as a 500. A Session rebuilt
 * without a Trace keeps its row's id, and records the source this process knows, else the one
 * its row stands for (`company` on the organization runtime's `org` row, `api` on the Agent
 * API's `api` row), else core's default.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bootModules } from "@prismshadow/penguin-core/kernel";
import {
  agentDir,
  agentsMdPath,
  createAgent,
  installPlugin,
  installSkill,
  libraryPlugin,
  saveProjectConfig,
  sessionMeta,
  systemConfigPath,
  userText,
} from "@prismshadow/penguin-core";
import type { SessionMetaPayload } from "@prismshadow/penguin-core";
import { createCoreSessionLoader } from "@prismshadow/penguin-library-platform/session-manager";
import type { AgentState } from "@prismshadow/penguin-library-session";
import {
  bindSdkAgentOpener,
  type SdkAgentAcquisition,
} from "@prismshadow/penguin-library-session/session-service";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { loadPluginSpecifiers } from "@prismshadow/penguin-library-plugin/loader";
import { SDK_AGENT_PLATFORM_PLUGIN, platformPluginBases } from "../src/plugin/platform-plugins.js";
import {
  apiClient,
  createTestApp,
  makeTempRoot,
  provisionUser,
  writeTraceFile,
} from "./helpers.js";

const PROJECT = "project-loader";
const AGENT = "default_agent";
const SID = "session-2026-07-06-11-00-00-abcd0001";

function pathExists(p: string): Promise<boolean> {
  return fs.stat(p).then(
    () => true,
    () => false,
  );
}

function meta(overrides: Partial<SessionMetaPayload> = {}): SessionMetaPayload {
  return {
    session_id: SID,
    model_id: "custom/m1",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "sp",
    agent_state: "/tmp/a",
    workspace: path.join("/tmp", "does-not-exist-xyz"),
    source: "user",
    ...overrides,
  };
}

function row(workspace: string): SessionRow {
  return {
    sessionId: SID,
    projectId: PROJECT,
    agentId: AGENT,
    modelId: "custom/m1",
    provider: "custom",
    workspace,
    approvalMode: "always-ask",
    title: null,
    createdAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  };
}

describe("session-loader", () => {
  let root: string;
  let sdkAgents: SdkAgentAcquisition;
  const loaderFor = (r: string, sources?: SessionSources) =>
    createCoreSessionLoader(r, sources, {}, bindSdkAgentOpener(sdkAgents, r));

  beforeAll(async () => {
    const loaded = await loadPluginSpecifiers(
      [SDK_AGENT_PLATFORM_PLUGIN],
      platformPluginBases(null),
    );
    expect(loaded.failed.size).toBe(0);
    const entry = loaded.loaded[0]!;
    const tree = await bootModules(entry.modules[0]!, {
      ifaces: entry.ifaces!,
      resources: { register: () => () => {}, claim: () => undefined },
    });
    sdkAgents = tree.api<SdkAgentAcquisition>("SdkAgentModule", "SdkAgentAcquisition");
  });

  beforeEach(async () => {
    root = await makeTempRoot();
    // Initialize Agent State (createAgent creates the directory and system_config.yaml).
    await createAgent({ root, projectId: PROJECT, agentId: AGENT });
    // Configure Model m1 so recovery doesn't fail on a missing Model (unless the test deletes it on purpose).
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "custom", model_id: "m1" },
      models: [{ provider: "custom", model_id: "m1", context_window: 1000 }],
    });
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("Trace exists but the Workspace was deleted → 409 session_unrecoverable, original message preserved", async () => {
    await writeTraceFile(root, PROJECT, AGENT, "2026-07-06", SID, 1, [
      sessionMeta(meta()), // workspace points to a nonexistent directory
      userText("hi"),
    ]);
    const loader = loaderFor(root);
    const err = await loader.load(row("/tmp/does-not-exist-xyz")).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(409);
    expect((err as HttpError).code).toBe("session_unrecoverable");
    expect((err as HttpError).message).toContain("Workspace no longer exists");
  });

  it("Trace exists but the Model was removed from config → 409 session_unrecoverable", async () => {
    const ws = path.join(root, "ws");
    await fs.mkdir(ws, { recursive: true });
    await writeTraceFile(root, PROJECT, AGENT, "2026-07-06", SID, 1, [
      sessionMeta(meta({ model_id: "removed-model", workspace: ws })),
      userText("hi"),
    ]);
    const loader = loaderFor(root);
    const err = await loader.load(row(ws)).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(409);
    expect((err as HttpError).code).toBe("session_unrecoverable");
    expect((err as HttpError).message).toContain("Model is not in the Project config");
  });

  it("no Trace and the Workspace deleted (self-heal branch) → 409 workspace_missing", async () => {
    const loader = loaderFor(root);
    const err = await loader.load(row("/tmp/gone-workspace-abc")).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(409);
    expect((err as HttpError).code).toBe("workspace_missing");
  });

  it("self-heal rebuild keeps the row's id and re-records a registry-known source in the fresh session_meta; an unknown one is company on an org row, api on an api row, user on any other", async () => {
    // The anthropic pair constructs without a credential (the same pair session-index
    // creates over HTTP); custom/m1 would demand a key at client construction.
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 1000 }],
    });
    const ws = path.join(root, "ws-heal");
    await fs.mkdir(ws, { recursive: true });
    const healRow: SessionRow = {
      ...row(ws),
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    };

    // Origin known to this process (e.g. a schedule-created Session rebuilt after adoption):
    // the fresh session_meta must re-record it — meta is the single source of truth, and the
    // rebuilt Session's Trace is the only place the origin can survive.
    const sources = new SessionSources();
    sources.set(SID, "schedule");
    const known = await loaderFor(root, sources).load(healRow);
    // Under the row's own id: everything keyed by it (a messaging binding, a terminal) stays.
    expect(known.sessionId).toBe(SID);
    const knownMeta = (known as unknown as { metaMessage: { payload: { source?: string } } })
      .metaMessage;
    expect(knownMeta.payload.source).toBe("schedule");
    (known as unknown as { dispose(): void }).dispose();

    // No registry entry (e.g. the process restarted and no Trace was ever written): the
    // rebuilt Session takes core's default, a person's conversation.
    const unknown = await loaderFor(root, new SessionSources()).load(healRow);
    const unknownMeta = (unknown as unknown as { metaMessage: { payload: { source?: string } } })
      .metaMessage;
    expect(unknownMeta.payload.source).toBe("user");
    (unknown as unknown as { dispose(): void }).dispose();

    // The same on a row only the server writes, waiting for its first run: the row says what
    // the Session is — a company Session on the organization runtime's, an API Session on the
    // Agent API's.
    for (const [client, source] of [
      ["org", "company"],
      ["api", "api"],
    ] as const) {
      const rebuilt = await loaderFor(root, new SessionSources()).load({
        ...healRow,
        client,
      });
      const rebuiltMeta = (rebuilt as unknown as { metaMessage: { payload: { source?: string } } })
        .metaMessage;
      expect(rebuiltMeta.payload.source, client).toBe(source);
      (rebuilt as unknown as { dispose(): void }).dispose();
    }
  });

  it("cold restore distinguishes missing Agent (404 agent_not_found, no state created) from missing Trace — even when a stale Trace exists", async () => {
    const ws = path.join(root, "ws-missing-agent");
    await fs.mkdir(ws, { recursive: true });
    const loader = loaderFor(root);

    // 1. Missing Agent with no Trace -> 404 agent_not_found, no directory created.
    const ghostId = "ghost_agent";
    const ghostErr = await loader.load({ ...row(ws), agentId: ghostId }).catch((e) => e);
    expect(ghostErr).toBeInstanceOf(HttpError);
    expect((ghostErr as HttpError).status).toBe(404);
    expect((ghostErr as HttpError).code).toBe("agent_not_found");
    expect(await pathExists(agentDir(root, PROJECT, ghostId))).toBe(false);

    // 2. Missing Agent with a leftover Trace file -> still 404 agent_not_found, no config created.
    const orphanId = "orphan_trace_agent";
    await writeTraceFile(root, PROJECT, orphanId, "2026-07-06", SID, 1, [
      sessionMeta(meta({ workspace: ws })),
      userText("stale"),
    ]);
    const orphanErr = await loader.load({ ...row(ws), agentId: orphanId }).catch((e) => e);
    expect(orphanErr).toBeInstanceOf(HttpError);
    expect((orphanErr as HttpError).status).toBe(404);
    expect((orphanErr as HttpError).code).toBe("agent_not_found");
    expect(await pathExists(systemConfigPath(root, PROJECT, orphanId))).toBe(false);
  });
});

describe("host L2 SDK boundary: SessionService.createSession + cold restore", () => {
  it("shares existing-Agent opening across creation and cold restore, refuses missing Agent without side effects, acquires fresh Agents per Session, and preserves installed contributions", async () => {
    const t = await createTestApp();
    try {
      const { cookie } = await provisionUser(t.app, "l2host");
      const api = apiClient(t.app, cookie);
      const createdProj = (await (
        await api.post("/api/projects", { projectId: "l2host-p1", name: "L2 Host" })
      ).json()) as { project: { projectId: string } };
      const projectId = createdProj.project.projectId;
      await api.put(`/api/projects/${projectId}/models`, {
        defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
        models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6", contextWindow: 128_000 }],
      });

      // 1. Direct SessionService.createSession on a missing Agent -> 404 agent_not_found, nothing created.
      const missingErr = await t.deps.sessionService
        .createSession({ projectId, agentId: "never_provisioned" })
        .catch((e) => e);
      expect(missingErr).toBeInstanceOf(HttpError);
      expect((missingErr as HttpError).status).toBe(404);
      expect((missingErr as HttpError).code).toBe("agent_not_found");
      expect(await pathExists(agentDir(t.root, projectId, "never_provisioned"))).toBe(false);

      // 2. Explicit Agent creation + installed contributions (local skill + shipped plan hook).
      const agentId = "worker_agent";
      expect((await api.post(`/api/projects/${projectId}/agents`, { agentId })).status).toBe(201);
      await fs.writeFile(agentsMdPath(t.root, projectId, agentId), "Host prompt v1\n", "utf8");
      await installSkill(t.root, projectId, agentId, {
        name: "host-fixture-skill",
        content:
          "---\nname: host-fixture-skill\ndescription: Host fixture skill metadata\n---\nBody.\n",
      });
      await installPlugin(t.root, projectId, agentId, libraryPlugin("plan")!);

      const agentState = t.deps.tree.api<AgentState>("SessionRuntimeModule", "AgentState");

      // 3. New Session creation via SessionService.createSession -> active Session 1 gets v1 + contributions.
      const ws = path.join(t.root, "ws-host");
      await fs.mkdir(ws, { recursive: true });
      const s1 = await t.deps.sessionService.createSession({
        projectId,
        agentId,
        workspace: ws,
      });
      const active1 = agentState.entries.get(s1.sessionId)?.session as unknown as {
        metaMessage: { payload: { system_prompt: string } };
        runUserPromptHook: (name: string, prompt: string) => Promise<{ context: string } | null>;
      };
      expect(active1.metaMessage.payload.system_prompt).toContain("Host prompt v1");
      expect(active1.metaMessage.payload.system_prompt).toContain("host-fixture-skill");
      expect(await active1.runUserPromptHook("plan", "check plan")).not.toBeNull();

      // Update Agent state on disk while Session 1 stays active.
      await fs.writeFile(agentsMdPath(t.root, projectId, agentId), "Host prompt v2\n", "utf8");

      // 4. Second new Session gets a fresh SDK Agent seeing v2; Session 1 keeps v1.
      const s2 = await t.deps.sessionService.createSession({
        projectId,
        agentId,
        workspace: ws,
      });
      const active2 = agentState.entries.get(s2.sessionId)?.session as unknown as {
        metaMessage: { payload: { system_prompt: string } };
      };
      expect(active2.metaMessage.payload.system_prompt).toContain("Host prompt v2");
      expect(active1.metaMessage.payload.system_prompt).toContain("Host prompt v1");

      // 5. Cold restore of a persisted Session via SessionManager -> createCoreSessionLoader:
      //    evict s2 from active table, write a Trace shard, and cold-load it.
      await writeTraceFile(t.root, projectId, agentId, "2026-07-06", s2.sessionId, 1, [
        sessionMeta({
          session_id: s2.sessionId,
          provider: "anthropic",
          model_id: "claude-sonnet-4-6",
          model_context_window: 128_000,
          system_prompt: active2.metaMessage.payload.system_prompt,
          agent_state: path.join(agentDir(t.root, projectId, agentId), "agent_state"),
          workspace: ws,
          source: "user",
        }),
        userText("hello before restart"),
      ]);
      // Mutate Agent state again before cold-restoring s2: restored s2 keeps its recorded v2
      // context while a newly created s3 picks up v3.
      await fs.writeFile(agentsMdPath(t.root, projectId, agentId), "Host prompt v3\n", "utf8");
      // Evict idle entry so preload must cold-restore through the shared loader.
      t.deps.manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
      expect(agentState.entries.get(s2.sessionId)).toBeUndefined();
      await t.deps.manager.preload(s2.sessionId);
      const restored = agentState.entries.get(s2.sessionId)?.session as unknown as {
        metaMessage: { payload: { system_prompt: string } };
        runUserPromptHook: (name: string, prompt: string) => Promise<{ context: string } | null>;
      };
      expect(restored).toBeDefined();
      expect(restored).not.toBe(active2);
      expect(restored.metaMessage.payload.system_prompt).toContain("Host prompt v2");
      expect(await restored.runUserPromptHook("plan", "after cold restore")).not.toBeNull();

      const s3 = await t.deps.sessionService.createSession({
        projectId,
        agentId,
        workspace: ws,
      });
      const active3 = agentState.entries.get(s3.sessionId)?.session as unknown as {
        metaMessage: { payload: { system_prompt: string } };
      };
      expect(active3.metaMessage.payload.system_prompt).toContain("Host prompt v3");
      expect(restored.metaMessage.payload.system_prompt).toContain("Host prompt v2");
    } finally {
      await t.cleanup();
    }
  });
});
