/**
 * Integration tests for createCoreSessionLoader (#3/#13): failures recovering a
 * historical Session (Workspace deleted / Model removed from config / Trace
 * missing session_meta) all collapse into HttpError(409, session_unrecoverable),
 * preserving the original core message instead of bubbling up as a 500, and saying in its
 * details what is wrong with a Workspace that can't be reached. A Trace file in which no context
 * has begun is no Trace, and one whose first record the disk still refuses is waited for. A Session
 * rebuilt without a Trace keeps its row's id, and records the source this process knows, else the
 * one its row stands for (`company` on the organization runtime's `org` row, `api` on the Agent
 * API's `api` row), else core's default.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Agent,
  createAgent,
  isProjectConfigReadError,
  isSessionMeta,
  loadProjectConfig,
  readExistingAgentDirState,
  saveProjectConfig,
  sessionMeta,
  systemConfigPathFrom,
  tracesDir,
  tracesDirFrom,
  userText,
  Writer,
} from "@prismshadow/penguin-core";
import type { SessionMetaPayload } from "@prismshadow/penguin-core";
import { createCoreSessionLoader } from "@prismshadow/penguin-library-platform/session-manager";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { makeTempRoot, writeTraceFile } from "./helpers.js";

const PROJECT = "project-loader";
const AGENT = "default_agent";
const SID = "session-2026-07-06-11-00-00-abcd0001";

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
  const loaderFor = (r: string, sources?: SessionSources) =>
    createCoreSessionLoader(
      r,
      (projectId, agentId) => createAgent({ root: r, projectId, agentId }),
      sources,
    );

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
    expect((err as HttpError).details).toEqual({ workspaceTrouble: "missing" });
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
    expect((err as HttpError).details).toEqual({ workspaceTrouble: "missing" });
  });

  it("a Trace file without a line in it, left by a server that died → rebuilt under its id", async () => {
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 1000 }],
    });
    const ws = path.join(root, "ws-empty");
    await fs.mkdir(ws, { recursive: true });
    const file = await writeTraceFile(root, PROJECT, AGENT, "2026-07-06", SID, 1, []);
    await fs.writeFile(file, "");
    const loader = loaderFor(root);
    const loaded = await loader.load({
      ...row(ws),
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    });
    expect(loaded.sessionId).toBe(SID);
    (loaded as unknown as { dispose(): void }).dispose();
  });

  it("a subagent whose first record the disk refuses → 409 that says so, until there is room", async () => {
    const model = { provider: "anthropic", model_id: "claude-sonnet-4-6" };
    await saveProjectConfig(root, PROJECT, {
      default_model: model,
      models: [{ ...model, context_window: 1000 }],
    });
    const ws = path.join(root, "ws-full");
    await fs.mkdir(ws, { recursive: true });
    // A file where the Trace folder goes: every write is refused.
    const traces = tracesDir(root, PROJECT, AGENT);
    await fs.rm(traces, { recursive: true, force: true });
    await fs.writeFile(traces, "");
    const writer = new Writer({ tracesDir: traces, sessionId: SID });
    await writer.write(sessionMeta(meta({ ...model, workspace: ws, source: "subagent" })));
    const sources = new SessionSources();
    sources.set(SID, "subagent");
    const loader = loaderFor(root, sources);
    const err = await loader.load(row(ws)).catch((e) => e);
    expect((err as HttpError).code).toBe("session_unrecoverable");
    expect((err as HttpError).message).toContain("until the disk takes its Trace");

    await fs.rm(traces);
    const loaded = await loader.load(row(ws));
    expect(loaded.sessionId).toBe(SID);
    (loaded as unknown as { dispose(): void }).dispose();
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

  it("resolves Trace from injected resolveAgentDir, preserves ProjectConfigReadError, and validates no-Trace switchTo in one config read", async () => {
    await saveProjectConfig(root, PROJECT, {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 1000 }],
    });
    const ws = path.join(root, "ws-resolved");
    await fs.mkdir(ws, { recursive: true });

    // Only resolvedDir holds the Trace for SID; conventional agentDir has none.
    const resolvedDir = path.join(root, "resolved-agent");
    await fs.mkdir(path.dirname(systemConfigPathFrom(resolvedDir)), { recursive: true });
    await fs.writeFile(
      systemConfigPathFrom(resolvedDir),
      "system_prompt: RESOLVED_PROMPT\n",
      "utf8",
    );
    const traceDay = path.join(tracesDirFrom(resolvedDir), "2026-07-06");
    await fs.mkdir(traceDay, { recursive: true });
    const records = [
      sessionMeta(
        meta({
          provider: "anthropic",
          model_id: "claude-sonnet-4-6",
          system_prompt: "RECORDED_PROMPT",
          workspace: ws,
        }),
      ),
      userText("hi"),
    ];
    await fs.writeFile(
      path.join(traceDay, `${SID}_001.jsonl`),
      `${records.map((r) => JSON.stringify(r)).join("\n")}\n`,
      "utf8",
    );

    let configReads = 0;
    let configFailure: unknown;
    const loader = createCoreSessionLoader(
      root,
      async (projectId, agentId) => {
        const existing = await readExistingAgentDirState(resolvedDir);
        if (existing === null) throw new Error("missing");
        return Agent.fromDirectory(existing, {
          agentDir: resolvedDir,
          projectConfig: () => {
            configReads += 1;
            if (configFailure !== undefined) return Promise.reject(configFailure);
            return loadProjectConfig(root, projectId);
          },
          identity: { root, projectId, agentId },
        });
      },
      undefined,
      { resolveAgentDir: () => resolvedDir },
    );

    const traceRow: SessionRow = {
      ...row(ws),
      provider: "anthropic",
      modelId: "claude-sonnet-4-6",
    };
    const noTraceRow: SessionRow = {
      ...traceRow,
      sessionId: "session-2026-07-06-11-00-00-abcd8888",
    };

    // Cold resume probes resolvedDir (not conventional dir) instead of taking no-Trace self-heal.
    const resumed = await loader.load(traceRow);
    try {
      expect(resumed.sessionId).toBe(SID);
      expect(resumed.hasPendingInput?.()).toBe(true);
      expect(resumed.metaMessage && isSessionMeta(resumed.metaMessage)).toBe(true);
      if (resumed.metaMessage && isSessionMeta(resumed.metaMessage)) {
        expect(resumed.metaMessage.payload.system_prompt).toBe("RECORDED_PROMPT");
      }
    } finally {
      await resumed.dispose?.();
    }

    // Config read failures pass through as ProjectConfigReadError on both Trace and no-Trace loads.
    const cause = new Error("config_store_offline");
    configFailure = cause;
    for (const targetRow of [traceRow, noTraceRow]) {
      const err = await loader.load(targetRow).catch((e: unknown) => e);
      expect(err).not.toBeInstanceOf(HttpError);
      expect(isProjectConfigReadError(err)).toBe(true);
      expect((err as { cause?: unknown }).cause).toBe(cause);
    }
    configFailure = undefined;

    // No-Trace switchTo with an unconfigured model rejects 409 model_not_configured after one read.
    configReads = 0;
    await expect(
      loader.load(noTraceRow, { switchTo: { provider: "anthropic", modelId: "not-configured" } }),
    ).rejects.toMatchObject({ status: 409, code: "model_not_configured" });
    expect(configReads).toBe(1);
  });
});
