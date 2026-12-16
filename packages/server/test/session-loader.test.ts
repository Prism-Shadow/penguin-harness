/**
 * Integration tests for createCoreSessionLoader (#3/#13): failures recovering a
 * historical Session (Workspace deleted / Model removed from config / Trace
 * missing session_meta) all collapse into HttpError(409, session_unrecoverable),
 * preserving the original core message instead of bubbling up as a 500. A Session rebuilt
 * without a Trace keeps its row's id, and records the source this process knows, else the one
 * its row stands for (`company` on the organization runtime's `org` row, `api` on the Agent
 * API's `api` row), else core's default.
 */
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bootModules } from "@prismshadow/penguin-core/kernel";
import {
  agentDir,
  createAgent,
  saveProjectConfig,
  sessionMeta,
  systemConfigPath,
  userText,
} from "@prismshadow/penguin-core";
import type { SessionMetaPayload } from "@prismshadow/penguin-core";
import { createCoreSessionLoader } from "@prismshadow/penguin-library-platform/session-manager";
import {
  bindSdkAgentOpener,
  type SdkAgentAcquisition,
} from "@prismshadow/penguin-library-session/sdk-agent";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { loadPluginSpecifiers } from "@prismshadow/penguin-library-plugin/loader";
import { APP_PLUGINS_DIR } from "../src/hmr/platform.js";
import { makeTempRoot, writeTraceFile } from "./helpers.js";

const PROJECT = "project-loader";
const AGENT = "default_agent";
const SID = "session-2026-07-06-11-00-00-abcd0001";
const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SESSION_PLUGIN = "@prismshadow/penguin-library-session";

function stagedAppPluginsDir(): string {
  const devDir = path.join(SERVER_DIR, "plugins", APP_PLUGINS_DIR);
  return fsSync.existsSync(devDir) ? devDir : path.join(SERVER_DIR, "dist", APP_PLUGINS_DIR);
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
    createCoreSessionLoader(r, bindSdkAgentOpener(sdkAgents, r), sources);

  beforeAll(async () => {
    const loaded = await loadPluginSpecifiers(
      [SESSION_PLUGIN],
      [{ file: path.join(stagedAppPluginsDir(), "package.json"), builtin: true, flat: true }],
      { strict: true },
    );
    expect(loaded.failed.size).toBe(0);
    const entry = loaded.loaded.find((p) => p.specifier === SESSION_PLUGIN)!;
    const mod = entry.modules.find((m) => m.manifest.name === "SdkAgentModule")!;
    const tree = await bootModules(mod, {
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

  it("cold restore rejects missing Agent with 404 agent_not_found without creating state, even with a stale Trace", async () => {
    const ws = path.join(root, "ws-missing-agent");
    await fs.mkdir(ws, { recursive: true });
    const loader = loaderFor(root);

    const ghostErr = await loader.load({ ...row(ws), agentId: "ghost_agent" }).catch((e) => e);
    expect(ghostErr).toBeInstanceOf(HttpError);
    expect((ghostErr as HttpError).status).toBe(404);
    expect((ghostErr as HttpError).code).toBe("agent_not_found");
    expect(fsSync.existsSync(agentDir(root, PROJECT, "ghost_agent"))).toBe(false);

    await writeTraceFile(root, PROJECT, "orphan_trace_agent", "2026-07-06", SID, 1, [
      sessionMeta(meta({ workspace: ws })),
      userText("stale"),
    ]);
    const orphanErr = await loader
      .load({ ...row(ws), agentId: "orphan_trace_agent" })
      .catch((e) => e);
    expect(orphanErr).toBeInstanceOf(HttpError);
    expect((orphanErr as HttpError).status).toBe(404);
    expect((orphanErr as HttpError).code).toBe("agent_not_found");
    expect(fsSync.existsSync(systemConfigPath(root, PROJECT, "orphan_trace_agent"))).toBe(false);
  });
});
