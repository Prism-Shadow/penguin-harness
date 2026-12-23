/**
 * Agent.createSession's Workspace handling and vault injection (no network needed; only
 * constructs the Session, never sends a request).
 *
 * A host recreating a Session that never ran passes its id: the Session keeps it until its
 * first record lands in a Trace, after which the id refuses a second creation; an id that
 * could name a path outside the Trace directory is refused before any workspace is created.
 *
 * Regression: an explicitly given Workspace must be an existing directory. When it
 * does not exist, a clear error must be thrown rather than auto-creating it, and bash must not
 * be started with an invalid cwd after Session creation, which would throw a misleading
 * `spawn bash ENOENT`. A temporary workspace is only created when no Workspace is specified.
 *
 * vault: the Agent vault's (agent_state/.vault.toml) **key names** are
 * injected into the assembled system prompt; values are never injected.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { taskRunState } from "@prismshadow/amsp/records";
import type {
  CompactionSettings,
  ModelRef,
  OpenContextOptions,
  OpenedContext,
  Session,
  SystemConfig,
} from "../src/index.js";
import {
  agentsMdPath,
  hooksDir,
  projectConfigPath,
  sessionScratchpadDir,
  skillsDir,
  systemConfigPath,
  tracesDir,
  workspacesDir,
} from "../src/state/paths.js";
import {
  addModel,
  assistantText,
  compactionBegin,
  compactionEnd,
  createAgent,
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  imageUrlMessage,
  installSkill,
  loadProjectConfig,
  entryDefaultThinkingLevel,
  ModelSwitchRefusedError,
  requestBegin,
  requestEnd,
  saveProjectConfig,
  sessionMeta,
  sessionUpdate,
  setProviderConnection,
  setVaultEntry,
  userText,
} from "../src/index.js";
import { metaMaxTokens } from "../src/agent.js";
import { findLatestTraceFile, readTrace } from "../src/trace/index.js";
import { mapThinkingLevel } from "../src/llm/index.js";
import { ManagedSubagentSession } from "../src/environment/tools/subagent/index.js";
import { stubProviderKeys } from "./provider-keys.js";
import { seedProject } from "./seeded-project.js";
import type {
  EnvironmentConfig,
  EnvironmentServices,
  SubagentHandle,
  SubagentRunner,
  ThinkingLevelName,
} from "../src/interfaces/index.js";

// Captures the services buildRuntime hands to each Environment, so tests can drive the REAL
// subagent runner (the spawn closure in agent.ts). Spawning only constructs the child Session,
// and pulling a single message from handle.run yields the child session_meta before any LLM
// request is issued — no network is ever touched. The wrapper is otherwise transparent, so
// every other test in this file behaves as with the real class.
const capturedEnvServices = vi.hoisted(() => ({
  list: [] as unknown[],
  instances: [] as { listTools: () => Promise<unknown> }[],
}));
vi.mock("../src/environment/index.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/environment/index.js")>();
  class CapturingEnvironment extends mod.Environment {
    constructor(config: EnvironmentConfig) {
      super(config);
      capturedEnvServices.list.push(config.services);
      capturedEnvServices.instances.push(this);
    }
  }
  return { ...mod, Environment: CapturingEnvironment };
});

// Captures every GenerativeModelConfig buildRuntime constructs: the effective thinking level
// is no longer observable through session_meta (it holds invariants only) — assertions read
// the construction default from the captured config instead.
const capturedLLMConfigs = vi.hoisted(() => ({ list: [] as { thinkingLevel?: string }[] }));

/**
 * The provider stream, scripted for the few tests that run a Session for real: while `replies`
 * is set, every GenerativeModel constructed has its provider client's stream replaced by one
 * that answers each request with the next reply, as a text-only response, and keeps the
 * messages it was sent. A reply that is an Error fails its request. Everything above the
 * provider client runs for real. A request past the script is answered with a text that says
 * so, which the test's assertions then name.
 */
const scriptedProvider = vi.hoisted(() => {
  const state = { replies: null as (string | Error)[] | null, requests: [] as unknown[] };
  const install = (model: unknown): void => {
    const client = (model as { client: { _client: { _streamingResponseInternal: unknown } } })
      .client._client;
    client._streamingResponseInternal = async function* (options: { messages: unknown[] }) {
      state.requests.push(JSON.parse(JSON.stringify(options.messages)) as unknown);
      const text = state.replies?.shift() ?? "(a request the script did not expect)";
      if (text instanceof Error) throw text;
      // MMSP's usage buckets, each a modality split; text only here.
      const textBucket = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
      const usage = (prompt: number | null, response: number | null) => ({
        cached_tokens: prompt === null ? null : textBucket(0),
        prompt_tokens: prompt === null ? null : textBucket(prompt),
        thoughts_tokens: null,
        response_tokens: response === null ? null : textBucket(response),
      });
      yield {
        role: "assistant",
        event_type: "stop",
        content_items: [],
        usage_metadata: usage(10, null),
        finish_reason: null,
      };
      yield {
        role: "assistant",
        event_type: "delta",
        content_items: [{ type: "text.delta", text }],
        usage_metadata: null,
        finish_reason: null,
      };
      yield {
        role: "assistant",
        event_type: "stop",
        content_items: [],
        usage_metadata: usage(null, 1),
        finish_reason: "stop",
      };
    };
  };
  return { state, install };
});

vi.mock("../src/llm/index.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/llm/index.js")>();
  class CapturingGenerativeModel extends mod.GenerativeModel {
    constructor(config: ConstructorParameters<typeof mod.GenerativeModel>[0]) {
      super(config);
      capturedLLMConfigs.list.push(config as { thinkingLevel?: string });
      if (scriptedProvider.state.replies !== null) scriptedProvider.install(this);
    }
  }
  return { ...mod, GenerativeModel: CapturingGenerativeModel };
});

let tmpRoot: string;
let prevHome: string | undefined;
let restoreKeys: () => void;

beforeEach(async () => {
  prevHome = process.env.PENGUIN_HOME;
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-harness-"));
  process.env.PENGUIN_HOME = tmpRoot;
  restoreKeys = stubProviderKeys();
  // The Project a host would have seeded: core itself carries no models.
  await seedProject(tmpRoot);
});

afterEach(async () => {
  if (prevHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = prevHome;
  restoreKeys();
  scriptedProvider.state.replies = null;
  scriptedProvider.state.requests = [];
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

// effectiveMaxContextLength moved to llm/context-limits.ts; its derivation (window-derived
// compaction threshold, issue #218) is covered in test/context-limits.test.ts.

/**
 * Edits the default Agent's on-disk `system_config.yaml`: a Session runs on the Agent State as
 * it is on disk when each of its model contexts opens, never on the Agent object's load-time
 * snapshot — so a test that wants a config to take effect writes it here.
 */
async function patchSystemConfig(patch: (cfg: SystemConfig) => void): Promise<void> {
  const file = systemConfigPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
  const cfg = parseYaml(await fs.readFile(file, "utf8")) as SystemConfig;
  patch(cfg);
  await fs.writeFile(file, stringifyYaml(cfg), "utf8");
}

/** Drains the session's lazy first-run bootstrap so the engine (and its LLM) exists for inspection. */
async function bootstrapped(session: unknown): Promise<void> {
  const gen = (session as { ensureReady(): AsyncGenerator<unknown> }).ensureReady();
  for await (const _ of gen) {
    // drain: the bootstrap's own events aren't under test here
  }
}

/** Runs a Session stream (a run, a compaction, a switch) to its end, keeping what it streamed. */
async function drain(gen: AsyncGenerator<AmspRecord, unknown>): Promise<AmspRecord[]> {
  const all: AmspRecord[] = [];
  for (;;) {
    const res = await gen.next();
    if (res.done) return all;
    all.push(res.value);
  }
}

describe("metaMaxTokens (meta-request budget tightened by the per-model cap)", () => {
  it("keeps the budget unless the per-model cap is smaller; never raises it", () => {
    expect(metaMaxTokens(300, undefined)).toBe(300); // no per-model cap: the budget as-is
    expect(metaMaxTokens(300, 8000)).toBe(300); // ample cap: the small budget stays
    expect(metaMaxTokens(300, 128)).toBe(128); // pinned below the budget: the cap binds
    expect(metaMaxTokens(2048, 1024)).toBe(1024); // vision-describer budget, same rule
    expect(metaMaxTokens(300, -1)).toBe(300); // -1 = uncapped: never tightens to -1 (issue #55 sibling)
  });
});

describe("Agent.createSession workspace handling", () => {
  it("throws a clear error when the given workspace does not exist (no auto-create)", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "nested", "does-not-exist");
    await expect(agent.createSession({ workspaceDir: ws })).rejects.toThrow(/does not exist/);
    // Must not be auto-created.
    await expect(fs.stat(ws)).rejects.toThrow();
  });

  it("throws when the given workspace path is not a directory", async () => {
    const agent = await createAgent();
    const filePath = path.join(tmpRoot, "a-file");
    await fs.writeFile(filePath, "x", "utf8");
    await expect(agent.createSession({ workspaceDir: filePath })).rejects.toThrow(
      /is not a directory/,
    );
  });

  it("accepts an existing directory and resolves it to an absolute path", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    expect(session.workspaceDir).toBe(ws);
    expect(path.isAbsolute(session.workspaceDir)).toBe(true);
  });

  it("rejects a model reference that is not in the Project config with a clear error", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-bad-model");
    await fs.mkdir(ws, { recursive: true });
    // A reference outside the config is not silently allowed (the unique key is provider +
    // model_id); the error is thrown before creating the temporary workspace.
    await expect(
      agent.createSession({
        workspaceDir: ws,
        modelId: "not-configured-model",
        provider: "custom",
      }),
    ).rejects.toThrow(/is not in the Project config/);
    await expect(
      agent.createSession({ workspaceDir: ws, modelId: "deepseek-v4-pro", provider: "openai" }),
    ).rejects.toThrow(/\(provider=openai, model_id=deepseek-v4-pro\)/);
  });

  it("passes model timeout from system_config to GenerativeModel", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...(cfg.model ?? {}), timeoutMs: 3456 };
    });
    const ws = path.join(tmpRoot, "ws-timeout");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({ workspaceDir: ws });
    await bootstrapped(session);
    const llm = (session as unknown as { engine: { deps: { llm: unknown } } }).engine.deps.llm;

    expect((llm as { requestTimeoutMs?: number }).requestTimeoutMs).toBe(3456);
  });
});

describe("Agent.createSession under a given id (a host recreating a Session that never ran)", () => {
  const ID = "session-2026-07-06-11-00-00-abcd0001";

  it("keeps the given id until the Session's first record lands, and refuses it from then on", async () => {
    const agent = await createAgent();
    const first = await agent.createSession({ sessionId: ID });
    expect(first.sessionId).toBe(ID);
    // Never ran: nothing is on disk under the id, so a host that lost the object recreates it.
    const again = await agent.createSession({ sessionId: ID });
    expect(again.sessionId).toBe(ID);

    await bootstrapped(again);
    const located = await findLatestTraceFile(
      tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      ID,
    );
    const head = (await readTrace(located!.path))[0]!;
    expect((head.payload as { session_id?: string }).session_id).toBe(ID);
    // A Trace exists now: only a resume may continue it.
    await expect(agent.createSession({ sessionId: ID })).rejects.toThrow(/already has a Trace/);
  });

  it("refuses an id that could name a path outside the Trace directory, creating no workspace", async () => {
    const agent = await createAgent();
    const workspaces = workspacesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const before = await fs.readdir(workspaces).catch(() => []);
    await expect(agent.createSession({ sessionId: "../elsewhere" })).rejects.toThrow(
      /may contain only letters, digits/,
    );
    expect(await fs.readdir(workspaces).catch(() => [])).toEqual(before);
  });
});

describe("Agent.createSession model reference ((provider, model_id) pair)", () => {
  it("records the pair reference in session_meta (default_model when unspecified)", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-ref-default");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      // Defaults to the default_model reference; session_meta carries the pair reference
      // (same source that Trace writes).
      const meta = session.metaMessage.payload as { provider: string; model_id: string };
      expect(meta.provider).toBe("deepseek");
      expect(meta.model_id).toBe("deepseek-flash");
      expect(session.provider).toBe("deepseek");
      expect(session.modelId).toBe("deepseek-flash");
    } finally {
      session.dispose();
    }
  });

  it("selects the entry named by the pair, even when a second group sells the same model_id", async () => {
    // A user-run proxy resells claude-sonnet-4-6 under the same upstream id: the two entries
    // coexist and the pair — not the bare id — decides which one (and therefore which
    // credential and base_url) the Session runs on.
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "myproxy",
      model_id: "claude-sonnet-4-6",
      api_key: "proxy-key",
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-ref-pair");
    await fs.mkdir(ws, { recursive: true });
    const vendor = await agent.createSession({
      workspaceDir: ws,
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    });
    try {
      expect(vendor.provider).toBe("anthropic");
      expect(vendor.modelId).toBe("claude-sonnet-4-6");
    } finally {
      vendor.dispose();
    }
    const proxied = await agent.createSession({
      workspaceDir: ws,
      modelId: "claude-sonnet-4-6",
      provider: "myproxy",
    });
    try {
      expect(proxied.provider).toBe("myproxy");
      expect(proxied.modelId).toBe("claude-sonnet-4-6");
    } finally {
      proxied.dispose();
    }
  });

  it("rejects half a reference: modelId without provider, and provider without modelId", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-ref-half");
    await fs.mkdir(ws, { recursive: true });
    // A bare model_id is never resolved against the config, not even when exactly one entry
    // carries it (gpt-6-astra is unique here): the group is the caller's to name.
    await expect(agent.createSession({ workspaceDir: ws, modelId: "gpt-6-astra" })).rejects.toThrow(
      /must be given as a \(provider, model_id\) pair/,
    );
    // The mirror case: provider alone is not a reference either.
    await expect(agent.createSession({ workspaceDir: ws, provider: "deepseek" })).rejects.toThrow(
      /must be given as a \(provider, model_id\) pair/,
    );
    // Neither half given is the documented "use the Project default" path, not an error.
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      expect(session.provider).toBe("deepseek");
      expect(session.modelId).toBe("deepseek-flash");
    } finally {
      session.dispose();
    }
  });
});

describe("Agent.createSession thinking level (explicit option wins over the Agent config)", () => {
  // A context's level is the LLM object's construction default (the Session's live pin
  // overrides it per request); nothing is recorded — the level is a per-request parameter.
  const defaultLevelOf = async (session: unknown): Promise<unknown> => {
    await bootstrapped(session);
    return (session as { engine: { deps: { llm: { defaultThinkingLevel?: unknown } } } }).engine
      .deps.llm.defaultThinkingLevel;
  };

  it("falls back to the Agent config for the llm default", async () => {
    const agent = await createAgent();
    // A new Agent is written with a level — the only source when no option is given.
    expect(agent.state.systemConfig.model?.thinking_level).toBeDefined();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "high" };
    });
    const ws = path.join(tmpRoot, "ws-thinking-default");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      expect(await defaultLevelOf(session)).toBe("high");
      expect(mapThinkingLevel("high")).toBeDefined(); // the name maps onto the wire enum
    } finally {
      session.dispose();
    }
  });

  it("uses an explicit thinkingLevel over the Agent config (subagent inheritance rides on this)", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-thinking-explicit");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws, thinkingLevel: "high" });
    try {
      expect(await defaultLevelOf(session)).toBe("high");
    } finally {
      session.dispose();
    }
  });

  // The full resolution chain (the single rule, comment-pinned at Agent.configuredThinkingLevel
  // and mirrored by the web draft picker's display): Agent explicit `model.thinking_level` >
  // Project `default_chat.thinking_level` > the model's own default.
  it("falls back to the Project's default_chat.thinking_level when the Agent config has none", async () => {
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.default_chat = { thinking_level: "high" };
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    const agent = await createAgent();
    // A hand-edited config without a level (a new Agent is always written with one).
    await patchSystemConfig((cfg) => {
      delete cfg.model?.thinking_level;
    });
    const ws = path.join(tmpRoot, "ws-thinking-project");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      expect(await defaultLevelOf(session)).toBe("high");
    } finally {
      session.dispose();
    }
  });

  it("Agent explicit level wins over the project default; the model's own default is the last resort", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "high" };
    });
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.default_chat = { thinking_level: "low" };
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    const ws = path.join(tmpRoot, "ws-thinking-chain");
    await fs.mkdir(ws, { recursive: true });
    // The Agent's explicit "high" beats the project's "low".
    const explicit = await agent.createSession({ workspaceDir: ws });
    try {
      expect(await defaultLevelOf(explicit)).toBe("high");
    } finally {
      explicit.dispose();
    }
    // No explicit level and no project default -> the default model's own level (MMSP's;
    // none where it names none), never a built-in one. Both halves of the chain are read from
    // disk when a context opens, so the SAME Agent object sees the Project config edited
    // underneath it.
    const noDefault = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    delete noDefault.default_chat;
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, noDefault);
    await patchSystemConfig((cfg) => {
      delete cfg.model?.thinking_level;
    });
    const builtin = await agent.createSession({ workspaceDir: ws });
    const entry = noDefault.models.find((m) => m.model_id === noDefault.default_model?.model_id)!;
    try {
      expect(await defaultLevelOf(builtin)).toBe(entryDefaultThinkingLevel(noDefault, entry));
    } finally {
      builtin.dispose();
    }
  });
  // Every stored level is explicit and is the level requests go out at: a new Session holds
  // the config's level as it applies on its model, and a new Agent is written with the level a
  // new chat in its Project sends. DeepSeek V4 Pro lists none / low / high / max.
  const v4Pro = { provider: "deepseek", modelId: "deepseek-v4-pro" };
  it("pins a new Session's level as the config's level applies on its model", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "medium" };
    });
    const ws = path.join(tmpRoot, "ws-thinking-pin");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws, ...v4Pro });
    try {
      expect(session.thinkingLevel).toBe("high");
      expect(await defaultLevelOf(session)).toBe("high");
    } finally {
      session.dispose();
    }
    const asked = await agent.createSession({
      workspaceDir: ws,
      ...v4Pro,
      thinkingLevel: "xhigh",
    });
    try {
      // DeepSeek runs xhigh as high.
      expect(asked.thinkingLevel).toBe("high");
    } finally {
      asked.dispose();
    }
  });

  it("writes a new Agent's level as the Project's new-chat level on its default model", async () => {
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.default_model = { provider: v4Pro.provider, model_id: v4Pro.modelId };
    cfg.default_chat = { thinking_level: "medium" };
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    expect((await createAgent()).state.systemConfig.model?.thinking_level).toBe("high");
  });

  it("writes a new Agent's level as the default model's own level when the Project names none", async () => {
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.default_model = { provider: v4Pro.provider, model_id: v4Pro.modelId };
    delete cfg.default_chat;
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    // One the model lists: never the "medium" it does not.
    expect(["none", "low", "high", "max"]).toContain(
      (await createAgent()).state.systemConfig.model?.thinking_level,
    );
  });

  // A Chat Completions row sends no level until opted in: an existing stored level (Agent,
  // Project default, Session pin) must not start going out as reasoning_effort. Wire-level
  // half: thinking-opt-in.test.ts.
  it("withholds every stored level on a custom Chat Completions row until its override opts it in", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "my-chat-model",
      client_type: "openai-chat",
      base_url: "http://127.0.0.1:9/v1",
      api_key: "sk-local",
    });
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.default_chat = { thinking_level: "high" };
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-thinking-opt-in");
    await fs.mkdir(ws, { recursive: true });
    const llmOf = async (session: unknown) => {
      await bootstrapped(session);
      return (session as { engine: { deps: { llm: { withholdsThinking?: boolean } } } }).engine.deps
        .llm;
    };
    const ref = { modelId: "my-chat-model", provider: "custom" };

    const stored = await agent.createSession({ workspaceDir: ws, ...ref, thinkingLevel: "max" });
    try {
      expect((await llmOf(stored)).withholdsThinking).toBe(true);
    } finally {
      stored.dispose();
    }

    // Ticking two levels in the model editor opts the row in; a config write rebuilds the
    // Project's runtimes, so the Agent is loaded again.
    const optedIn = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    const entry = optedIn.models.find((m) => m.model_id === "my-chat-model")!;
    entry.thinking_levels = ["low", "high"];
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, optedIn);
    const reloaded = await createAgent();
    const sent = await reloaded.createSession({ workspaceDir: ws, ...ref, thinkingLevel: "max" });
    try {
      expect((await llmOf(sent)).withholdsThinking).toBe(false);
    } finally {
      sent.dispose();
    }
  });
});

describe("run_subagent spawning follows the PARENT session (never the Project default)", () => {
  /** The subagent runner captured from the most recently constructed real Environment. */
  function lastSpawnedRunner(): SubagentRunner {
    const services = capturedEnvServices.list.at(-1) as EnvironmentServices | undefined;
    const runner = services?.subagentRunner;
    expect(runner).toBeDefined();
    return runner!;
  }

  /**
   * Spawns through the real runner and reads the child session_meta — the first message
   * handle.run yields, emitted before any LLM request. The child's effective thinking
   * level is no longer in session_meta (invariants only): the stream is advanced up to
   * the child's tool_list_ready event — the point where the lazy bootstrap has constructed
   * the LLM — and the captured config (the last one pushed) is read there; the generator
   * is closed right after, so nothing is ever sent upstream.
   */
  async function spawnedChildMeta(
    runner: SubagentRunner,
    input: Parameters<SubagentRunner["spawn"]>[0],
  ): Promise<{
    provider: string;
    model_id: string;
    workspace: string;
    source?: string;
    llm: { thinkingLevel?: string };
  }> {
    const handle = await runner.spawn(input);
    let llm: { thinkingLevel?: string } | undefined;
    try {
      const gen = handle.run({ messages: [userText("noop")] });
      const first = await gen.next();
      expect(first.done).toBe(false);
      const msg = first.value as AmspRecord;
      expect(msg.type).toBe("session_meta");
      // Child messages are stamped with the child Session id as the origin hop.
      expect(msg.origin?.[0]).toBe(handle.sessionId);
      for (;;) {
        const next = await gen.next();
        expect(next.done).toBe(false);
        if (((next.value as AmspRecord).payload as { type?: string }).type === "tool_list_ready") {
          llm = capturedLLMConfigs.list.at(-1)!;
          break;
        }
      }
      await gen.return(null);
      return {
        ...(msg.payload as {
          provider: string;
          model_id: string;
          workspace: string;
          source?: string;
        }),
        llm: llm!,
      };
    } finally {
      handle.dispose();
    }
  }

  it("inherits the parent's model pair, thinking level, and workspace when the args omit them", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...(cfg.model ?? {}), thinking_level: "high" };
    });
    const ws = path.join(tmpRoot, "ws-inherit");
    await fs.mkdir(ws, { recursive: true });
    // The parent runs a NON-default model: the Project default (deepseek pair) must not leak in.
    const parent = await agent.createSession({
      workspaceDir: ws,
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    });
    const runner = lastSpawnedRunner();
    try {
      const child = await spawnedChildMeta(runner, {});
      expect(child.provider).toBe("anthropic");
      expect(child.model_id).toBe("claude-sonnet-4-6");
      expect(child.llm.thinkingLevel).toBe("high");
      // Workspace inheritance (behavior that predates model/thinking inheritance): locked here.
      expect(child.workspace).toBe(ws);
      // The spawn site marks the child's own session_meta as subagent-created — the single
      // source of truth the server derives from (its registration fallback cannot mask this).
      expect(child.source).toBe("subagent");
    } finally {
      parent.dispose();
    }
  });

  it("still honors an explicit (provider, model_id) pair over inheritance", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "high" };
    });
    const ws = path.join(tmpRoot, "ws-inherit-explicit");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({
      workspaceDir: ws,
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    });
    const runner = lastSpawnedRunner();
    try {
      const child = await spawnedChildMeta(runner, {
        modelId: "deepseek-v4-pro",
        provider: "deepseek",
      });
      expect(child.provider).toBe("deepseek");
      expect(child.model_id).toBe("deepseek-v4-pro");
      // Thinking level and workspace are inherited implicitly even with an explicit model.
      expect(child.llm.thinkingLevel).toBe("high");
      expect(child.workspace).toBe(ws);
    } finally {
      parent.dispose();
    }
  });

  it("passes 'no thinking level' down when the parent has none (the child config never applies)", async () => {
    // helper_agent's own seeded config pins "medium". With the config chain always resolving
    // (Agent explicit > Project default_chat > built-in "medium"), a parent with NO level can
    // only come from the explicit tri-state null (an SDK caller suppressing the chain). That
    // null must reach the child as-is: falling back to the child's own config here was the
    // fallback hole — the child must show no level at all.
    await createAgent({ agentId: "helper_agent" });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-inherit-none");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws, thinkingLevel: null });
    // The parent LLM is only constructed by the lazy bootstrap — drive it before reading.
    await bootstrapped(parent);
    const parentLLM = capturedLLMConfigs.list.at(-1)!;
    const runner = lastSpawnedRunner();
    try {
      expect("thinkingLevel" in parentLLM).toBe(false);
      const child = await spawnedChildMeta(runner, { agentId: "helper_agent" });
      // The tri-state null reached the child: no level at all, not helper_agent's "medium".
      expect("thinkingLevel" in child.llm).toBe(false);
    } finally {
      parent.dispose();
    }
  });

  it("a child whose Task throws closes it before the error reaches the parent, and its Trace reads it stopped", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-child-throws");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    const handle = await runner.spawn({});
    // The child's own Environment (the one its spawn constructed) fails while its first context opens.
    vi.spyOn(capturedEnvServices.instances.at(-1)!, "listTools").mockRejectedValue(
      new Error("the toolset is gone"),
    );
    try {
      const forwarded: AmspRecord[] = [];
      const run = handle.run({ messages: [userText("go")] });
      await expect(
        (async () => {
          for (;;) {
            const res = await run.next();
            if (res.done) return;
            forwarded.push(res.value);
          }
        })(),
      ).rejects.toThrow("the toolset is gone");

      // The parent saw the child's close, origin-stamped, before the throw.
      const childTypes = forwarded
        .filter((m) => m.origin?.[0] === handle.sessionId)
        .map((m) => (m.payload as { type?: string }).type);
      expect(childTypes.slice(-2)).toEqual(["abort", "task_end"]);
      const located = await findLatestTraceFile(
        tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
        handle.sessionId,
      );
      const childTrace = await readTrace(located!.path);
      expect(
        childTrace.filter((m) => (m.payload as { type?: string }).type === "task_end"),
      ).toHaveLength(1);
      expect(taskRunState(childTrace).running).toBe(false);
    } finally {
      handle.dispose();
      parent.dispose();
    }
  });

  it("pins an explicit spawn-time thinking level over inheritance (run_subagent's thinking_level)", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...(cfg.model ?? {}), thinking_level: "high" };
    });
    const ws = path.join(tmpRoot, "ws-thinking-override");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    try {
      const child = await spawnedChildMeta(runner, { thinkingLevel: "low" });
      // The explicit level wins over the parent's effective "high"; the rest of the spawn
      // still follows the parent (workspace locked here as the cheap witness).
      expect(child.llm.thinkingLevel).toBe("low");
      expect(child.workspace).toBe(ws);
    } finally {
      parent.dispose();
    }
  });

  it("pins an explicit spawn-time thinking level even when the parent has no level at all", async () => {
    // With the parent suppressing the config chain (tri-state null), an explicit spawn level
    // must still apply — the override sits above the inherit-or-null resolution, not below it.
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-thinking-override-none");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws, thinkingLevel: null });
    const runner = lastSpawnedRunner();
    try {
      const child = await spawnedChildMeta(runner, { thinkingLevel: "high" });
      expect(child.llm.thinkingLevel).toBe("high");
    } finally {
      parent.dispose();
    }
  });

  it("rejects half a model reference at the runner layer (never completed from the parent's half)", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-inherit-half");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    try {
      await expect(runner.spawn({ modelId: "claude-sonnet-4-6" })).rejects.toThrow(
        /must be given as a \(provider, model_id\) pair/,
      );
      await expect(runner.spawn({ provider: "anthropic" })).rejects.toThrow(
        /must be given as a \(provider, model_id\) pair/,
      );
    } finally {
      parent.dispose();
    }
  });

  it("makes a cross-agent child follow the parent session, not its own Agent config", async () => {
    // Seed the second Agent first (spawn verifies its system_config exists); its own seeded
    // config and the Project default model must both lose to the parent.
    await createAgent({ agentId: "helper_agent" });
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...(cfg.model ?? {}), thinking_level: "low" };
    });
    const ws = path.join(tmpRoot, "ws-inherit-cross");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({
      workspaceDir: ws,
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    });
    const runner = lastSpawnedRunner();
    try {
      const child = await spawnedChildMeta(runner, { agentId: "helper_agent" });
      expect(child.provider).toBe("anthropic");
      expect(child.model_id).toBe("claude-sonnet-4-6");
      expect(child.llm.thinkingLevel).toBe("low");
      expect(child.workspace).toBe(ws);
    } finally {
      parent.dispose();
    }
  });

  it("resuming a released child session does not re-emit session_meta onto the parent stream", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-resume-no-meta");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    try {
      const spawned = await runner.spawn({});
      const childSessionId = spawned.sessionId;
      // First run emits session_meta (or takeMeta takes it) and persists the child Trace.
      expect(spawned.takeMeta?.()?.type).toBe("session_meta");
      scriptedProvider.state.replies = ["done"];
      for await (const _ of spawned.run({ messages: [userText("initial")] })) {
        // drain first run so the Trace file is written
      }
      spawned.dispose();

      // Resuming the same child session later (e.g. via input_subagent after release) must not
      // emit session_meta a second time, which would write a duplicate subagent pointer in the
      // parent Trace.
      const resumed = await runner.resume!({ sessionId: childSessionId });
      try {
        expect(resumed.takeMeta?.() ?? null).toBeNull();
        scriptedProvider.state.replies = ["done again"];
        const emitted: AmspRecord[] = [];
        for await (const msg of resumed.run({ messages: [userText("follow-up")] })) {
          emitted.push(msg);
        }
        expect(emitted.length).toBeGreaterThan(0);
        expect(emitted.some((m) => m.type === "session_meta")).toBe(false);
      } finally {
        resumed.dispose();
      }
    } finally {
      parent.dispose();
    }
  });

  it("a resumed child has the tools it was spawned with: no way to spawn a child of its own", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-resume-tools");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    const toolsOf = async (handle: SubagentHandle): Promise<string[]> => {
      scriptedProvider.state.replies = ["done"];
      const names: string[] = [];
      for await (const msg of handle.run({ messages: [userText("go")] })) {
        const p = msg.payload as { type?: string; tools?: { name: string }[] };
        if (p.type === "tool_list_ready") names.push(...p.tools!.map((tool) => tool.name));
      }
      await handle.dispose();
      return names;
    };
    try {
      const spawned = await runner.spawn({});
      const before = await toolsOf(spawned);
      const after = await toolsOf(await runner.resume!({ sessionId: spawned.sessionId }));
      expect(before).toContain("exec_command");
      expect(before).not.toContain("run_subagent");
      expect(after).toEqual(before);
    } finally {
      await parent.dispose();
    }
  });

  it("a message sent while a child still opens its first context is read at its next step", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-early-message");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    scriptedProvider.state.replies = ["first answer", "second answer"];
    const child = new ManagedSubagentSession(await lastSpawnedRunner().spawn({}));
    try {
      child.startRun([userText("look at A", "parent_agent")]);
      // No request yet, so no Task its Session could steer.
      expect(scriptedProvider.state.requests).toHaveLength(0);
      expect(child.steer([userText("also look at B", "parent_agent")])).toBe(true);
      expect(child.steer([userText("and at C", "parent_agent")])).toBe(true);
      await child.whenSettled();
      expect(child.exit).toEqual({ status: "completed" });
      expect(scriptedProvider.state.requests).toHaveLength(2);
      const second = JSON.stringify(scriptedProvider.state.requests[1]);
      expect(second.indexOf("also look at B")).toBeGreaterThan(0);
      expect(second.indexOf("and at C")).toBeGreaterThan(second.indexOf("also look at B"));
      expect(child.lastAssistantText).toBe("second answer");
    } finally {
      child.kill();
      await child.whenSettled();
      await parent.dispose();
    }
  });

  const refused = () => Object.assign(new Error("the key was revoked"), { status: 401 });
  it.each([
    [
      "a message a starting child's model never got is named in the round's failure",
      () => [refused()],
      true,
    ],
    [
      "a message a starting child's model was sent is not, although that request failed",
      () => ["first answer", refused()],
      false,
    ],
  ])("%s", async (_title, replies, named) => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-early-message-lost");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    scriptedProvider.state.replies = replies();
    const child = new ManagedSubagentSession(await lastSpawnedRunner().spawn({}));
    try {
      child.startRun([userText("look at A", "parent_agent")]);
      expect(child.steer([userText("also look at B", "parent_agent")])).toBe(true);
      await child.whenSettled();
      expect(scriptedProvider.state.replies).toEqual([]);
      expect(child.exit?.status).toBe("failed");
      expect(child.exit?.note).toContain("the key was revoked");
      expect(child.exit?.note?.includes("also look at B")).toBe(named);
    } finally {
      child.kill();
      await child.whenSettled();
      await parent.dispose();
    }
  });

  describe("a released child that gets a message again", () => {
    /** The levels the requests of one round of the child go out at; the child is released after it. */
    const roundLevels = async (handle: SubagentHandle, pick?: ThinkingLevelName) => {
      scriptedProvider.state.replies = ["done"];
      if (pick !== undefined) handle.setThinkingLevel!(pick);
      const levels: (string | undefined)[] = [];
      for await (const msg of handle.run({ messages: [userText("go")] })) {
        const p = msg.payload as { type?: string; thinking_level?: string };
        if (p.type === "request_begin") levels.push(p.thinking_level);
      }
      await handle.dispose();
      return levels;
    };
    /** A parent whose own level, and its Agent's, is "low". */
    const parentAtLow = async () => {
      const agent = await createAgent();
      await patchSystemConfig((cfg) => {
        cfg.model = { ...cfg.model, thinking_level: "low" };
      });
      const ws = path.join(tmpRoot, "ws-released-level");
      await fs.mkdir(ws, { recursive: true });
      const parent = await agent.createSession({ workspaceDir: ws });
      return { agent, parent, runner: lastSpawnedRunner() };
    };

    it("goes on at the level of its last request, not at its Agent's", async () => {
      const { parent, runner } = await parentAtLow();
      try {
        const child = await runner.spawn({ thinkingLevel: "high" });
        const { sessionId } = child;
        expect(await roundLevels(child)).toEqual(["high"]);
        expect(await roundLevels(await runner.resume!({ sessionId }))).toEqual(["high"]);
        // A person's pick on the live child is what its next requests, and so its last one, use.
        expect(await roundLevels(await runner.resume!({ sessionId }), "max")).toEqual(["max"]);
        expect(await roundLevels(await runner.resume!({ sessionId }))).toEqual(["max"]);
      } finally {
        await parent.dispose();
      }
    });

    it("goes on at the level its new model runs it as, when the model was changed since", async () => {
      const { agent, parent, runner } = await parentAtLow();
      try {
        const child = await runner.spawn({
          provider: "anthropic",
          modelId: "claude-sonnet-4-6",
          thinkingLevel: "medium",
        });
        const { sessionId } = child;
        expect(await roundLevels(child)).toEqual(["medium"]);
        // Opened as a Session of its own, the child is switched to a model without "medium".
        const opened = await agent.resumeSession({ sessionId });
        await drain(opened.switchModel({ provider: "deepseek", modelId: "deepseek-v4-pro" }));
        expect(opened.modelId).toBe("deepseek-v4-pro");
        await opened.dispose();

        expect(await roundLevels(await runner.resume!({ sessionId }))).toEqual(["high"]);
      } finally {
        await parent.dispose();
      }
    });

    it("goes on at the level the host stores for it, when a person picked one since", async () => {
      const { parent, runner } = await parentAtLow();
      try {
        const child = await runner.spawn({ thinkingLevel: "high" });
        const { sessionId } = child;
        await roundLevels(child);
        scriptedProvider.state.replies = ["done"];
        const levels: (string | undefined)[] = [];
        parent.onBackgroundMessage((msg) => {
          const p = msg.payload as { type?: string; thinking_level?: string };
          if (msg.origin?.length && p.type === "request_begin") levels.push(p.thinking_level);
        });
        const resume = { agentId: DEFAULT_AGENT_ID, thinkingLevel: "max" } as const;
        await parent.sendToBackgroundSubagent(sessionId, [userText("go on")], { resume });
        await expect.poll(() => levels).toEqual(["max"]);
      } finally {
        await parent.dispose();
      }
    });
  });

  it("a resumed Session of a person's own goes on at its Agent's level, not at that of its last request", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-resumed-level");
    await fs.mkdir(ws, { recursive: true });
    const levels: (string | undefined)[] = [];
    const task = async (session: Session) => {
      scriptedProvider.state.replies = ["done"];
      for await (const msg of session.run([userText("go")])) {
        const p = msg.payload as { type?: string; thinking_level?: string };
        if (p.type === "request_begin") levels.push(p.thinking_level);
      }
      await session.dispose();
    };
    const session = await agent.createSession({ workspaceDir: ws });
    session.thinkingLevel = "high";
    await task(session);
    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "low" };
    });
    await task(await agent.resumeSession({ sessionId: session.sessionId }));
    expect(levels).toEqual(["high", "low"]);
  });

  it("resuming a child of an Agent that was deleted fails and does not bring the Agent back", async () => {
    const helper = await createAgent({ agentId: "helper_agent" });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-resume-deleted");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    try {
      const spawned = await runner.spawn({ agentId: "helper_agent" });
      await spawned.dispose();
      const helperDir = path.dirname(helper.state.stateDir);
      await fs.rm(helperDir, { recursive: true });
      await expect(
        runner.resume!({ agentId: "helper_agent", sessionId: spawned.sessionId }),
      ).rejects.toThrow(/not initialized/);
      await expect(fs.access(helperDir)).rejects.toThrow();
    } finally {
      await parent.dispose();
    }
  });

  it("inherits the parent's CURRENT model: a child spawned after an in-session switch runs on the switched-to model", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-inherit-switched");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({ workspaceDir: ws });
    const runner = lastSpawnedRunner();
    try {
      expect(parent.provider).toBe("deepseek");
      for await (const _ of parent.switchModel({
        provider: "anthropic",
        modelId: "claude-sonnet-4-6",
      })) {
        // a never-run Session switches silently
      }
      const child = await spawnedChildMeta(runner, {});
      expect(child.provider).toBe("anthropic");
      expect(child.model_id).toBe("claude-sonnet-4-6");
    } finally {
      parent.dispose();
    }
  });

  it("forwards the run input as an origin-tagged user message, after session_meta and the child's task_begin, before any model output", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-input-forward");
    await fs.mkdir(ws, { recursive: true });
    const parent = await agent.createSession({
      workspaceDir: ws,
      modelId: "claude-sonnet-4-6",
      provider: "anthropic",
    });
    const runner = lastSpawnedRunner();
    const handle = await runner.spawn({});
    try {
      // The child's user side has no other live source: a session's normal caller typed its
      // own input, but this caller is the PARENT — the frontend renders the child conversation
      // purely from these forwarded messages. (Regression: the panel showed no user messages
      // live, while a reload — child-Trace expansion — did show them.)
      const gen = handle.run({ messages: [userText("count the TODO items")] });
      const first = (await gen.next()).value as { type: string };
      expect(first.type).toBe("session_meta");
      // The child's Task opens first, the order its own Trace has: task_begin, then the input.
      const second = (await gen.next()).value as { origin?: string[]; payload: { type: string } };
      expect(second.origin).toEqual([handle.sessionId]);
      expect(second.payload.type).toBe("task_begin");
      // The input follows before the child's run goes on: pulling it never issues an LLM request.
      const third = await gen.next();
      expect(third.done).toBe(false);
      const msg = third.value as {
        type: string;
        origin?: string[];
        payload: { type: string; role?: string; text?: string };
      };
      expect(msg.origin).toEqual([handle.sessionId]);
      expect(msg.type).toBe("model_msg");
      expect(msg.payload).toMatchObject({
        type: "text",
        role: "user",
        text: "count the TODO items",
      });
      await gen.return(null);
    } finally {
      handle.dispose();
      parent.dispose();
    }
  });
});

describe("Agent.createSession custom audio input", () => {
  it("keeps a declaration across key rotation and limits it to the configured endpoint", async () => {
    const ref = { provider: "custom", model_id: "voice-example" };
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      ...ref,
      client_type: "openai-chat",
      base_url: "https://one.invalid",
      api_key: "sk-local",
    });
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.models.find((m) => m.model_id === ref.model_id)!.audio_input = true;
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, { ...ref, api_key: "sk-replaced" });
    const agent = await createAgent();
    const workspaceDir = path.join(tmpRoot, "ws-audio");
    await fs.mkdir(workspaceDir, { recursive: true });
    for (const baseUrl of ["https://one.invalid", "https://two.invalid"]) {
      const session = await agent.createSession({
        modelId: ref.model_id,
        provider: ref.provider,
        workspaceDir,
        baseUrl,
        apiKey: "sk-test",
      });
      try {
        await bootstrapped(session);
        expect((session as unknown as { modelHasAudio: boolean }).modelHasAudio).toBe(
          baseUrl === "https://one.invalid",
        );
      } finally {
        session.dispose();
      }
    }
  });
});

describe("Agent.createSession max output tokens (per-model cap wins over the Agent config)", () => {
  // Reads a constructed GenerativeModel's request config (private; runtime-accessible for assertion).
  const uniConfigOf = (llm: unknown) =>
    (llm as { uniConfig?: { max_tokens?: number } }).uniConfig ?? {};

  it("uses the entry's max_tokens in llmConfig, and inherits the seeded 32000 when unset", async () => {
    // A pinned per-model cap wins over the Agent's ceiling.
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "local-32k",
      client_type: "openai",
      context_window: 32768,
      api_key: "sk-local",
      max_tokens: 8000,
    });
    const agent = await createAgent();
    expect(agent.state.systemConfig.model?.max_tokens).toBe(32000);
    const ws = path.join(tmpRoot, "ws-max-tokens");
    await fs.mkdir(ws, { recursive: true });

    const pinned = await agent.createSession({
      workspaceDir: ws,
      modelId: "local-32k",
      provider: "custom",
    });
    try {
      await bootstrapped(pinned);
      const llm = (pinned as unknown as { engine: { deps: { llm: unknown } } }).engine.deps.llm;
      expect(uniConfigOf(llm).max_tokens).toBe(8000);
    } finally {
      pinned.dispose();
    }

    // An unannotated entry (the default model) inherits the Agent value, as before.
    const inherited = await agent.createSession({ workspaceDir: ws });
    try {
      await bootstrapped(inherited);
      const llm = (inherited as unknown as { engine: { deps: { llm: unknown } } }).engine.deps.llm;
      expect(uniConfigOf(llm).max_tokens).toBe(32000);
    } finally {
      inherited.dispose();
    }
  });

  it("clamps a request to the entry's max_output_tokens, keeping it through an upsert", async () => {
    // The catalog writes a model's own output limit onto its row; a request to that model never
    // asks for more, whatever the Agent's ceiling. `penguin config model add` on the same row
    // (here: a new key) keeps the fact rather than dropping it.
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "out-16k",
      client_type: "openai",
      context_window: 1_000_000,
      api_key: "sk-local",
    });
    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    const row = cfg.models.find((m) => m.model_id === "out-16k")!;
    row.max_output_tokens = 16000;
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "out-16k",
      api_key: "sk-rotated",
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-output-cap");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      modelId: "out-16k",
      provider: "custom",
    });
    try {
      await bootstrapped(session);
      const llm = (session as unknown as { engine: { deps: { llm: unknown } } }).engine.deps.llm;
      // The value the next request would put on the wire (private; runtime-accessible).
      const nextCap = (
        llm as { effectiveMaxTokens(newMessages: AmspRecord[]): number | undefined }
      ).effectiveMaxTokens([]);
      expect(nextCap).toBe(16000);
    } finally {
      session.dispose();
    }
  });

  it("meta requests keep their small budget, tightened when the per-model cap is even smaller", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "local-32k",
      client_type: "openai",
      max_tokens: 8000,
      api_key: "sk-local",
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "tiny-cap",
      client_type: "openai",
      api_key: "sk-local",
      max_tokens: 128,
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-meta-cap");
    await fs.mkdir(ws, { recursive: true });

    // Ample per-model cap: the title one-shot keeps its own 300 budget (never raised to the cap).
    const ample = await agent.createSession({
      workspaceDir: ws,
      modelId: "local-32k",
      provider: "custom",
    });
    try {
      const bare = (ample as unknown as { createBareLLM?: () => unknown }).createBareLLM?.();
      expect(uniConfigOf(bare).max_tokens).toBe(300);
    } finally {
      ample.dispose();
    }

    // Cap pinned below the budget: the meta request must respect it too.
    const tiny = await agent.createSession({
      workspaceDir: ws,
      modelId: "tiny-cap",
      provider: "custom",
    });
    try {
      const bare = (tiny as unknown as { createBareLLM?: () => unknown }).createBareLLM?.();
      expect(uniConfigOf(bare).max_tokens).toBe(128);
    } finally {
      tiny.dispose();
    }
  });
});

describe("Agent.createSession fast mode (session requests only, never the meta ones)", () => {
  const uniConfigOf = (llm: unknown) =>
    (llm as { uniConfig?: { fast_mode?: boolean } }).uniConfig ?? {};

  it("the entry's fast_mode reaches the session LLM and is withheld from the meta LLM", async () => {
    // The scoping decision the whole feature rests on: the premium tier is what the user is
    // waiting on, so it rides the session's own requests, while background one-shots (title
    // generation here; read_file's vision describer builds from the *vision* model's entry and
    // so cannot inherit it at all) stay on the standard tier. Without this test the split is
    // asserted only by comments, and a refactor that hoists fastMode into a shared config
    // helper would start billing every session title at premium rates with all suites green.
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "fast-on",
      client_type: "openai",
      api_key: "sk-local",
      fast_mode: true,
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-fast-mode");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({
      workspaceDir: ws,
      modelId: "fast-on",
      provider: "custom",
    });
    try {
      await bootstrapped(session);
      const llm = (session as unknown as { engine: { deps: { llm: unknown } } }).engine.deps.llm;
      expect(uniConfigOf(llm).fast_mode).toBe(true);
      // The title one-shot on the same model must not carry it.
      const bare = (session as unknown as { createBareLLM?: () => unknown }).createBareLLM?.();
      expect("fast_mode" in uniConfigOf(bare)).toBe(false);
    } finally {
      session.dispose();
    }
  });

  it("an unannotated entry puts no fast_mode key on the wire at all", async () => {
    // Absent, not false: models without a fast tier reject the parameter, so every existing
    // config has to stay byte-identical on the wire.
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "fast-off",
      client_type: "openai",
      api_key: "sk-local",
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-fast-mode-off");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({
      workspaceDir: ws,
      modelId: "fast-off",
      provider: "custom",
    });
    try {
      await bootstrapped(session);
      const llm = (session as unknown as { engine: { deps: { llm: unknown } } }).engine.deps.llm;
      expect("fast_mode" in uniConfigOf(llm)).toBe(false);
    } finally {
      session.dispose();
    }
  });
});

describe("Agent.createSession vault injection", () => {
  it("injects vault key names (never values) into the assembled system prompt", async () => {
    // Write the Agent vault to disk first; createSession reads that Agent's own .vault.toml.
    await setVaultEntry(
      tmpRoot,
      DEFAULT_PROJECT_ID,
      DEFAULT_AGENT_ID,
      "VAULT_ONLY_KEY",
      "vault-secret-value",
    );
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-vault");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({ workspaceDir: ws });
    try {
      const meta = session.metaMessage.payload as { system_prompt: string };
      // The "# Vault" statement is part of the template body; key names are injected at the
      // placeholder as a `- KEY` list.
      expect(meta.system_prompt).toContain("# Vault");
      expect(meta.system_prompt).toContain("- VAULT_ONLY_KEY");
      // Values never enter the model context.
      expect(meta.system_prompt).not.toContain("vault-secret-value");
    } finally {
      session.dispose();
    }
  });

  it("keeps the vault statement but lists no keys when the Agent has no vault", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-no-vault");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({ workspaceDir: ws });
    try {
      const meta = session.metaMessage.payload as { system_prompt: string };
      // No vault: the "# Vault" section statement is kept, and the
      // placeholder is replaced with an empty string, leaving no residue.
      expect(meta.system_prompt).toContain("# Vault");
      expect(meta.system_prompt).not.toContain("{{VAULT_KEYS}}");
      expect(meta.system_prompt).not.toContain("VAULT_ONLY_KEY");
    } finally {
      session.dispose();
    }
  });
});

describe("Agent.createSession skill metadata injection", () => {
  it("injects installed skill metadata lines (never bodies) into the assembled system prompt", async () => {
    await installSkill(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, {
      name: "demo-skill",
      content:
        "---\nname: demo-skill\ndescription: Demo skill for tests.\nversion: 2026.07.16.1\n---\n\nSKILL_BODY_NOT_IN_PROMPT\n",
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-skills");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({ workspaceDir: ws });
    try {
      const meta = session.metaMessage.payload as { system_prompt: string };
      expect(meta.system_prompt).toContain("# Skills");
      expect(meta.system_prompt).toContain("- `demo-skill` — Demo skill for tests.");
      // Only metadata is injected; the model reads the body on demand.
      expect(meta.system_prompt).not.toContain("SKILL_BODY_NOT_IN_PROMPT");
      expect(meta.system_prompt).not.toContain("{{SKILL_METADATA}}");
    } finally {
      session.dispose();
    }
  });
});

describe("Agent model contexts are assembled from the Agent State on disk, at every context open", () => {
  const promptOf = (session: { metaMessage: AmspRecord }): string =>
    (session.metaMessage.payload as { system_prompt: string }).system_prompt;
  const mdFile = () => agentsMdPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
  const typeOf = (msg: AmspRecord | undefined): string | undefined =>
    (msg?.payload as { type?: string } | undefined)?.type;
  /** The engine-facing context opener (the Session's wrapper around the Agent's factory), reachable once the first-run bootstrap has resolved the toolset. */
  const openerOf = (session: unknown) =>
    (
      session as {
        engine: {
          deps: {
            openNextContext: (opts: OpenContextOptions) => Promise<OpenedContext>;
          };
        };
      }
    ).engine.deps.openNextContext;
  /** Opens the Session's next context through its opener, collecting the records the opener publishes. */
  async function openNext(
    session: unknown,
  ): Promise<{ opened: OpenedContext; records: AmspRecord[] }> {
    const records: AmspRecord[] = [];
    const opened = await openerOf(session)({ emit: (msg) => records.push(msg) });
    return { opened, records };
  }
  /** The config the most recently constructed GenerativeModel was given. */
  const lastBuilt = () =>
    capturedLLMConfigs.list.at(-1) as
      { systemPrompt?: string; tools?: { name: string }[]; thinkingLevel?: string } | undefined;
  const toolNames = (tools: { name: string }[] | undefined): string[] =>
    (tools ?? []).map((t) => t.name);
  /** The vault the Environment's command session registry injects at every spawn. */
  const environmentVaultOf = (session: unknown): Record<string, string> =>
    (session as { environment: { commandSessions: { vault: Record<string, string> } } }).environment
      .commandSessions.vault;

  it("createSession assembles from disk, not from the Agent's load-time snapshot", async () => {
    const agent = await createAgent();
    await fs.writeFile(mdFile(), "EDITED AFTER LOAD", "utf8");
    await patchSystemConfig((cfg) => {
      cfg.max_turns = 7;
    });
    const ws = path.join(tmpRoot, "ws-md-disk");
    await fs.mkdir(ws, { recursive: true });

    const session = await agent.createSession({ workspaceDir: ws });
    try {
      expect(promptOf(session)).toContain("EDITED AFTER LOAD");
      expect(
        (session as unknown as { engineDeps: { maxTurns?: number } }).engineDeps.maxTurns,
      ).toBe(7);
      // The Agent object's copies are the load-time snapshot; no Session runs on them.
      expect(agent.state.agentsMd).not.toContain("EDITED AFTER LOAD");
      expect(agent.state.systemConfig.max_turns).not.toBe(7);
    } finally {
      session.dispose();
    }
  });

  it("the compaction section is re-read from disk on demand, so an edited threshold reaches a running Session", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-live-compaction");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      const readCompaction = (
        session as unknown as {
          engineDeps: {
            readCompaction?: () => Promise<{ maxContextLength: number; mode: string }>;
          };
        }
      ).engineDeps.readCompaction!;

      await patchSystemConfig((cfg) => {
        cfg.compaction = { ...(cfg.compaction ?? {}), max_context_length: 40000, mode: "discard" };
      });
      // No rotation, no new Session: the reader the engine calls at each checkpoint answers
      // from the file as it is now.
      expect(await readCompaction()).toMatchObject({ maxContextLength: 40000, mode: "discard" });

      await patchSystemConfig((cfg) => {
        cfg.compaction = { ...(cfg.compaction ?? {}), max_context_length: 199000 };
      });
      expect((await readCompaction()).maxContextLength).toBe(199000);
    } finally {
      session.dispose();
    }
  });

  it("the compaction texts reach the engine with the Session's scratchpad filled in: keys the file lacks read as the defaults, and an edit on disk is what the next checkpoint reads", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-compaction-texts");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      const deps = (
        session as unknown as {
          engineDeps: {
            compaction?: CompactionSettings;
            readCompaction?: () => Promise<CompactionSettings>;
          };
        }
      ).engineDeps;
      const scratchpad = sessionScratchpadDir(
        tmpRoot,
        DEFAULT_PROJECT_ID,
        DEFAULT_AGENT_ID,
        session.sessionId,
      ).replaceAll("\\", "/");
      const defaults = await deps.readCompaction!();
      expect(deps.compaction).toEqual(defaults);
      for (const text of [defaults.prompt, defaults.handoffNote!]) {
        expect(text).toContain(`${scratchpad}/handoff/`);
        expect(text).not.toContain("{{SCRATCHPAD_DIR}}");
      }

      // A file from before the keys existed runs on what a new Agent's file holds.
      await patchSystemConfig((cfg) => {
        for (const key of ["prompt", "max_rounds", "reminder", "handoff_note"] as const) {
          delete cfg.compaction?.[key];
        }
      });
      expect(await deps.readCompaction!()).toEqual(defaults);

      await patchSystemConfig((cfg) => {
        cfg.compaction = {
          ...(cfg.compaction ?? {}),
          prompt: "P {{SCRATCHPAD_DIR}}",
          max_rounds: 2,
          reminder: "R {{ROUNDS_USED}}/{{ROUNDS_LEFT}} in {{SCRATCHPAD_DIR}}",
          handoff_note: "",
        };
      });
      expect(await deps.readCompaction!()).toMatchObject({
        prompt: `P ${scratchpad}`,
        maxRounds: 2,
        // The round counts are the engine's to fill, when it sends the line.
        reminder: `R {{ROUNDS_USED}}/{{ROUNDS_LEFT}} in ${scratchpad}`,
        // Blank stays blank: no harness prose, not the default.
        handoffNote: "",
      });
    } finally {
      session.dispose();
    }
  });

  it("the context opened after compaction is rebuilt whole — prompt, toolset, vault, run settings — and its records describe it", async () => {
    const agent = await createAgent();
    await patchSystemConfig((cfg) => {
      cfg.model = { ...(cfg.model ?? {}), thinking_level: "low" };
    });
    const ws = path.join(tmpRoot, "ws-rebuild");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      await bootstrapped(session);
      expect(toolNames(lastBuilt()!.tools)).toContain("write_file");
      expect(environmentVaultOf(session)).toEqual({});
      expect(promptOf(session)).not.toContain("EDITED DURING THE OLD CONTEXT");

      // Everything edited during the old context — by the model working on its own
      // configuration, or by hand in the Agent settings.
      await fs.writeFile(mdFile(), "EDITED DURING THE OLD CONTEXT", "utf8");
      await setVaultEntry(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, "NEW_API_KEY", "shh");
      await patchSystemConfig((cfg) => {
        cfg.tools = {
          ...(cfg.tools ?? {}),
          builtin: (cfg.tools?.builtin ?? []).filter((t) => t.name !== "write_file"),
        };
        cfg.compaction = { ...(cfg.compaction ?? {}), mode: "discard" };
        cfg.max_turns = 3;
        cfg.model = { ...(cfg.model ?? {}), thinking_level: "high" };
      });

      const { opened, records } = await openNext(session);

      // The new LLM object carries the re-assembled prompt, the re-read toolset and the
      // config's model defaults…
      const after = lastBuilt()!;
      expect(after.systemPrompt).toContain("EDITED DURING THE OLD CONTEXT");
      expect(after.systemPrompt).toContain("NEW_API_KEY");
      expect(toolNames(after.tools)).not.toContain("write_file");
      expect(toolNames(after.tools)).toContain("read_file");
      // The thinking level is the one exception: it was pinned when the Session was created
      // (its index row shows it), so the Agent's edit reaches new Sessions, not this one.
      expect(after.thinkingLevel).toBe("low");
      // …the vault's values went straight into the Environment's command environment…
      expect(environmentVaultOf(session)).toEqual({ NEW_API_KEY: "shh" });
      // …the engine settings follow the re-read config…
      expect(opened.maxTurns).toBe(3);
      expect(opened.compaction?.mode).toBe("discard");
      // …the meta the rotated Trace file opens with records exactly that prompt (the Session's
      // own meta follows the running context), and the toolset record is published for the
      // file head and the live stream.
      const recorded = (opened.sessionMeta!.payload as { system_prompt: string }).system_prompt;
      expect(recorded).toBe(after.systemPrompt);
      expect(promptOf(session)).toBe(recorded);
      expect(records.map(typeOf)).toEqual(["tool_list_ready"]);
      expect(toolNames((records[0]!.payload as { tools: { name: string }[] }).tools)).toEqual(
        toolNames(after.tools),
      );
    } finally {
      session.dispose();
    }
  });

  it("a Skill and a hook package written during the old context are the next context's", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-authored");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    const skillDir = path.join(
      skillsDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
      "clock-reading",
    );
    const hookDir = path.join(hooksDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "flow");
    try {
      await bootstrapped(session);

      // Written as plain files, the way a model working on its own configuration does it:
      // no installer, and a manifest that lists only the point it uses. The command is
      // host-triggered so the Session can be asked for it by name.
      await fs.mkdir(skillDir, { recursive: true });
      await fs.writeFile(
        path.join(skillDir, "SKILL.md"),
        "---\nname: clock-reading\ndescription: Reads analog clocks.\n---\n\nLook at the hands.\n",
      );
      await fs.mkdir(hookDir, { recursive: true });
      await fs.writeFile(
        path.join(hookDir, "hooks.json"),
        JSON.stringify({ user_prompt: [{ command: "start.mjs", trigger: "host" }] }),
      );
      await fs.writeFile(
        path.join(hookDir, "start.mjs"),
        'process.stdout.write(JSON.stringify({ context: "started" }));\n',
      );

      // Nothing changes in the middle of a context.
      expect(promptOf(session)).not.toContain("clock-reading");
      expect(await session.runUserPromptHook("flow", "go")).toBeNull();

      await openNext(session);
      expect(promptOf(session)).toContain("`clock-reading` — Reads analog clocks.");
      expect(await session.runUserPromptHook("flow", "go")).toEqual({ context: "started" });

      // The one switch over every package is read on the same schedule…
      await patchSystemConfig((cfg) => {
        cfg.hooks = { enabled: false };
      });
      expect(await session.runUserPromptHook("flow", "go")).toEqual({ context: "started" });
      await openNext(session);
      expect(await session.runUserPromptHook("flow", "go")).toBeNull();

      // …and so is a package's removal.
      await patchSystemConfig((cfg) => {
        cfg.hooks = { enabled: true };
      });
      await openNext(session);
      expect(await session.runUserPromptHook("flow", "go")).toEqual({ context: "started" });
      await fs.rm(hookDir, { recursive: true, force: true });
      await openNext(session);
      expect(await session.runUserPromptHook("flow", "go")).toBeNull();
    } finally {
      session.dispose();
    }
  });

  it("session_meta records no level; the config default and a null pin shape only the LLM base", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-thinking-meta");
    await fs.mkdir(ws, { recursive: true });
    const levelOf = (session: { metaMessage: AmspRecord }) =>
      (session.metaMessage.payload as { thinking_level?: string }).thinking_level;

    // The Agent's level pins the Session; a `null` pin (a subagent whose parent has none) runs
    // without a level. Neither is recorded: the level is a per-request parameter.
    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "high" };
    });
    const configured = await agent.createSession({ workspaceDir: ws });
    const unlevelled = await agent.createSession({ workspaceDir: ws, thinkingLevel: null });
    try {
      await bootstrapped(configured);
      expect(lastBuilt()!.thinkingLevel).toBe("high");
      expect(levelOf(configured)).toBeUndefined();
      await bootstrapped(unlevelled);
      expect(lastBuilt()!.thinkingLevel).toBeUndefined();
      expect(levelOf(unlevelled)).toBeUndefined();
    } finally {
      configured.dispose();
      unlevelled.dispose();
    }
  });

  it("toolPermission and the command policy are strict-tier: an edit lands at the next context open, not mid-context", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-strict-permission");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    const policyOf = () =>
      (
        session as unknown as { commandPolicy?: () => { enabled?: boolean } | undefined }
      ).commandPolicy?.();
    try {
      await bootstrapped(session);
      expect(session.toolPermission("read_file")).toBe("r");
      const openedWith = policyOf();
      await patchSystemConfig((cfg) => {
        cfg.tools = {
          ...(cfg.tools ?? {}),
          builtin: (cfg.tools?.builtin ?? []).map((t) =>
            t.name === "read_file" ? { ...t, permission: "rw" as const } : t,
          ),
        };
      });
      await fs.writeFile(
        projectConfigPath(tmpRoot, DEFAULT_PROJECT_ID),
        "[command_policy]\nenabled = false\n",
        "utf8",
      );
      // The running context's toolset and policy stand until rotation…
      expect(session.toolPermission("read_file")).toBe("r");
      expect(policyOf()).toBe(openedWith);
      // …and the next context opens with both edits.
      await openNext(session);
      expect(session.toolPermission("read_file")).toBe("rw");
      expect(policyOf()).toEqual({ enabled: false });
    } finally {
      session.dispose();
    }
  });

  it("thinkingLevel is plain engine state: an assignment rides requests while contexts keep their config base", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-thinking-pin");
    await fs.mkdir(ws, { recursive: true });
    const levelOf = (session: { metaMessage: AmspRecord }) =>
      (session.metaMessage.payload as { thinking_level?: string }).thinking_level;
    const engineLevelOf = (session: unknown) =>
      (session as { engine: { thinkingLevel?: string } }).engine.thinkingLevel;

    await patchSystemConfig((cfg) => {
      cfg.model = { ...cfg.model, thinking_level: "low" };
    });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      // Assigned before the first run: buffered on the Session, handed to the engine when
      // it is built. The context's own base stays the level pinned at creation ("low").
      session.thinkingLevel = "high";
      expect(session.thinkingLevel).toBe("high");
      expect(levelOf(session)).toBeUndefined();
      await bootstrapped(session);
      expect(lastBuilt()!.thinkingLevel).toBe("low");
      expect(engineLevelOf(session)).toBe("high");

      // Reassigned mid-session: engine state for every subsequent request; the context a
      // compaction opens still bases on the creation option and the config, and the meta
      // records nothing.
      session.thinkingLevel = "xhigh";
      expect(engineLevelOf(session)).toBe("xhigh");
      const { opened } = await openNext(session);
      expect(
        (opened.sessionMeta!.payload as { thinking_level?: string }).thinking_level,
      ).toBeUndefined();
      expect(lastBuilt()!.thinkingLevel).toBe("low");
      expect(session.thinkingLevel).toBe("xhigh");
    } finally {
      session.dispose();
    }
  });

  it("reconnects the new context's MCP Servers, bracketing the connect with the same event pair the first run uses", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-mcp-rotate");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    // The provider warns on stderr about the unreachable server; keep the test output clean.
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      await bootstrapped(session);
      // A server added during the old context. Its command cannot be spawned, so the connect
      // fails fast — and the outcome is recorded rather than hidden.
      await patchSystemConfig((cfg) => {
        cfg.tools = {
          ...(cfg.tools ?? {}),
          mcpServers: [{ name: "ghost", config: { command: "penguin-no-such-mcp-server" } }],
        };
      });

      const { records } = await openNext(session);

      expect(records.map(typeOf)).toEqual([
        "mcp_connect_begin",
        "mcp_connect_end",
        "tool_list_ready",
      ]);
      expect((records[0]!.payload as { servers: string[] }).servers).toEqual(["ghost"]);
      const end = records[1]!.payload as {
        status: string;
        results: { server: string; status: string }[];
      };
      expect(end.status).toBe("fatal");
      expect(end.results).toEqual([expect.objectContaining({ server: "ghost", status: "fatal" })]);
      expect(stderr).toHaveBeenCalledWith(
        expect.stringContaining('MCP server "ghost" unavailable'),
      );
    } finally {
      stderr.mockRestore();
      session.dispose();
    }
  });

  it("an Agent State that stops parsing before a rotation: the Session compacts, reopens the prompt and tools it had, and carries on from the summary", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-unreadable");
    await fs.mkdir(ws, { recursive: true });
    scriptedProvider.state.replies = [
      "Started.",
      "[summary]\n## Request\nFinish the task.\n## Next steps\nCarry on.\n[/summary]",
      "Carrying on.",
    ];
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "anthropic",
      modelId: "claude-sonnet-4-6",
    });
    // The compaction re-read and the opener both report the unreadable file on stderr.
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      await drain(session.run([userText("Start the task.")]));
      const prompt = promptOf(session);
      const tools = toolNames(lastBuilt()!.tools);
      const built = capturedLLMConfigs.list.length;
      // system_config.yaml no longer parses — an edit gone wrong mid-context.
      await fs.writeFile(systemConfigPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "");

      const compaction = await drain(session.compact());

      const end = compaction.find((m) => typeOf(m) === "compaction_end");
      expect((end?.payload as { status?: string } | undefined)?.status).toBe("completed");
      // The next context runs on a fresh LLM object with the prompt and tools in force.
      expect(capturedLLMConfigs.list.length).toBe(built + 1);
      expect(lastBuilt()!.systemPrompt).toBe(prompt);
      expect(toolNames(lastBuilt()!.tools)).toEqual(tools);
      expect(promptOf(session)).toBe(prompt);
      expect(stderr).toHaveBeenCalledWith(
        expect.stringContaining(
          "[penguin] the next context could not be assembled from the Agent State: Invalid Agent State config",
        ),
      );

      await drain(session.run([userText("Go on.")]));

      // The new context's first request opens with the summary.
      expect(scriptedProvider.state.replies).toEqual([]);
      const opening = JSON.stringify(scriptedProvider.state.requests.at(-1));
      expect(opening).toContain("[context_summary]");
    } finally {
      stderr.mockRestore();
      session.dispose();
    }
  });
});

describe("Session.switchModel on a real Agent (the composition layer's half)", () => {
  const TARGET = { provider: "anthropic", modelId: "claude-sonnet-4-6" };
  const lastBuilt = () =>
    capturedLLMConfigs.list.at(-1) as
      { modelId?: string; apiKey?: string; baseUrl?: string; systemPrompt?: string } | undefined;
  const modelIdOf = (session: { metaMessage: AmspRecord }): string =>
    (session.metaMessage.payload as { model_id: string }).model_id;
  /**
   * The opener the Session's engine calls for its next context, and the Session's way of
   * telling it which model a switch is moving to: `open()` is a plain rotation, `open(target)`
   * a switch's — what `Session.switchModel` sets around the engine's rotation.
   */
  function openerOf(session: unknown): (target?: ModelRef) => Promise<OpenedContext> {
    const internals = session as {
      switchTarget: ModelRef | undefined;
      engine: { deps: { openNextContext: (opts: OpenContextOptions) => Promise<OpenedContext> } };
    };
    return (target) => {
      internals.switchTarget = target;
      return internals.engine.deps
        .openNextContext({ emit: () => {} })
        .finally(() => (internals.switchTarget = undefined));
    };
  }

  it("a Session that never ran is re-assembled on the target: nothing recorded, and its first run opens on it", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-fresh");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      expect(session.provider).toBe("deepseek");
      expect(session.modelId).toBe("deepseek-flash");

      const events = await drain(session.switchModel(TARGET));

      expect(events).toEqual([]);
      expect(session.provider).toBe("anthropic");
      expect(session.modelId).toBe("claude-sonnet-4-6");
      // The re-assembled first context's meta names the target, and its prompt was assembled
      // for it (the Environment section names the model the context runs on).
      expect(modelIdOf(session)).toBe("claude-sonnet-4-6");
      expect((session.metaMessage.payload as { system_prompt: string }).system_prompt).toContain(
        "claude-sonnet-4-6",
      );
      // Nothing was recorded: an untouched Session must not look resumable.
      expect(await agent.latestSessionId()).toBeNull();

      // The first run builds the target's LLM and opens the Trace with the target's meta.
      await bootstrapped(session);
      expect(lastBuilt()!.modelId).toBe("claude-sonnet-4-6");
      const located = await findLatestTraceFile(
        tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
        session.sessionId,
      );
      const head = (await readTrace(located!.path))[0]!;
      expect(head.type).toBe("session_meta");
      expect((head.payload as { model_id: string }).model_id).toBe("claude-sonnet-4-6");
    } finally {
      session.dispose();
    }
  });

  it("a Session resumed with a switch still pending sends its first message on the target: the left file gains only the task_begin, the next opens with the target's meta and the summary, sent once", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-pending");
    await fs.mkdir(ws, { recursive: true });
    const sessionId = "session-2026-07-06-12-00-00-abcdef03";
    const dir = path.join(tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "2026-07-06");
    await fs.mkdir(dir, { recursive: true });
    const left = path.join(dir, `${sessionId}_001.jsonl`);
    // A context on the default model, closed by the switch's manual compaction, its target
    // recorded behind it by a harness that writes the record.
    const records: AmspRecord[] = [
      sessionMeta({
        session_id: sessionId,
        provider: "deepseek",
        model_id: "deepseek-flash",
        model_context_window: 1_000_000,
        system_prompt: "LEFT PROMPT",
        agent_state: "/agent/state",
        workspace: ws,
        source: "user",
      }),
      userText("Start the task."),
      requestBegin(),
      assistantText("Started."),
      requestEnd("completed"),
      compactionBegin({ reason: "manual", mode: "summarize", context: 10, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      assistantText("[summary]the story so far[/summary]"),
      requestEnd("completed"),
      compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      sessionUpdate({ provider: TARGET.provider, model_id: TARGET.modelId }),
    ];
    await fs.writeFile(left, records.map((m) => JSON.stringify(m) + "\n").join(""), "utf8");

    const session = await agent.resumeSession({ sessionId });
    try {
      scriptedProvider.state.replies = ["On it."];
      await drain(session.run([userText("Next step.")]));

      expect(lastBuilt()!.modelId).toBe(TARGET.modelId);
      const typeOf = (m: AmspRecord): string | undefined =>
        m.type === "session_meta" ? "session_meta" : (m.payload as { type?: string }).type;
      // The left file keeps what it had; the new Task's task_begin lands behind the record.
      const leftNow = await readTrace(left);
      expect(leftNow.length).toBe(records.length + 1);
      expect(typeOf(leftNow.at(-1)!)).toBe("task_begin");
      const located = await findLatestTraceFile(
        tracesDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID),
        sessionId,
      );
      expect(located!.index).toBe(2);
      const opened = await readTrace(located!.path);
      expect(opened[0]!.type).toBe("session_meta");
      expect((opened[0]!.payload as { model_id: string }).model_id).toBe(TARGET.modelId);
      const texts = opened
        .filter((m) => typeOf(m) === "text" && (m.payload as { role?: string }).role === "user")
        .map((m) => (m.payload as { text: string }).text);
      expect(texts[0]).toMatch(/^\[context_summary\]/);
      expect(texts[0]).toContain("the story so far");
      expect(texts[1]).toBe("Next step.");
      // The request carries the summary once, then the message.
      const sent = JSON.stringify(scriptedProvider.state.requests.at(-1));
      expect(sent.split("the story so far").length - 1).toBe(1);
      expect(sent).toContain("Next step.");
    } finally {
      session.dispose();
    }
  });

  it("refuses a target the Project config does not have, before anything happens", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-unknown");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      // A typed refusal, so a host maps it to its own code without reading the message.
      const refusal = await drain(
        session.switchModel({ provider: "custom", modelId: "nobody-configured-this" }),
      ).catch((e: unknown) => e);
      expect(refusal).toBeInstanceOf(ModelSwitchRefusedError);
      expect(refusal).toMatchObject({
        reason: "model_not_configured",
        message: expect.stringMatching(/is not in the Project config/) as unknown,
      });
      expect(session.modelId).toBe("deepseek-flash");
      expect(await agent.latestSessionId()).toBeNull();
    } finally {
      session.dispose();
    }
  });

  it("resolves the target against the Project config on disk, not the Agent's load-time snapshot", async () => {
    const agent = await createAgent();
    // Configured after the Agent loaded: the snapshot does not know it, the disk does.
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "myproxy",
      model_id: "claude-sonnet-4-6",
      base_url: "https://proxy.invalid/v1",
      api_key: "proxy-key",
    });
    expect(agent.projectConfig.models.some((m) => m.provider === "myproxy")).toBe(false);
    const ws = path.join(tmpRoot, "ws-switch-disk");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      await drain(session.switchModel({ provider: "myproxy", modelId: "claude-sonnet-4-6" }));
      expect(session.provider).toBe("myproxy");
      // The validation constructed the target's bare LLM on the target entry's own credentials.
      expect(lastBuilt()).toMatchObject({
        modelId: "claude-sonnet-4-6",
        apiKey: "proxy-key",
        baseUrl: "https://proxy.invalid/v1",
      });
      // The Agent's own copy of the config followed the read, so a child spawned from here —
      // which inherits the model just switched to — finds it configured.
      expect(agent.projectConfig.models.some((m) => m.provider === "myproxy")).toBe(true);
      const runner = (capturedEnvServices.list.at(-1) as EnvironmentServices).subagentRunner!;
      const child = await runner.spawn({});
      try {
        const gen = child.run({ messages: [userText("noop")] });
        const first = await gen.next();
        await gen.return(null);
        expect((first.value as AmspRecord).payload).toMatchObject({
          provider: "myproxy",
          model_id: "claude-sonnet-4-6",
        });
      } finally {
        child.dispose();
      }
    } finally {
      session.dispose();
    }
  });

  it("explicit creation credentials stay with the creation model: a context on another model runs on that entry's own", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-creds");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      apiKey: "creation-key",
      baseUrl: "https://creation.invalid/v1",
    });
    try {
      // The creation model's bare LLM (the credential check) carries the override.
      expect(lastBuilt()).toMatchObject({
        modelId: "deepseek-flash",
        apiKey: "creation-key",
        baseUrl: "https://creation.invalid/v1",
      });
      await drain(session.switchModel(TARGET));
      // The target's validation LLM, and the session LLM the first run builds, do not: the
      // key was handed in for one vendor and must never be sent to another.
      expect(lastBuilt()!.modelId).toBe("claude-sonnet-4-6");
      expect(lastBuilt()!.apiKey).toBeUndefined();
      expect(lastBuilt()!.baseUrl).toBeUndefined();
      await bootstrapped(session);
      expect(lastBuilt()!.modelId).toBe("claude-sonnet-4-6");
      expect(lastBuilt()!.apiKey).toBeUndefined();
    } finally {
      session.dispose();
    }
  });

  it("a rotation keeps the running model unless the opener is told the switch target", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-rotation");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      await bootstrapped(session);
      const open = openerOf(session);
      // The fold the engine asks for a steering message's images: the image record stays (as a
      // reference) only while the running context's model takes images.
      const { foldInputImages } = (
        session as unknown as {
          engine: {
            deps: { foldInputImages: (messages: AmspRecord[]) => Promise<AmspRecord[] | null> };
          };
        }
      ).engine.deps;
      const picture = [imageUrlMessage("https://images.invalid/pic.png")];

      // A plain rotation: the same model, re-assembled, with the vision answer its entry gives.
      const kept = await open();
      expect((kept.sessionMeta!.payload as { model_id: string }).model_id).toBe("deepseek-flash");
      const deepseek = agent.projectConfig.models.find((m) => m.model_id === "deepseek-flash")!;
      const keepsImage = async () =>
        (await foldInputImages(picture))!.some(
          (m) => (m.payload as { type: string }).type === "image_url",
        );
      expect(await keepsImage()).toBe(deepseek.vision !== false);
      expect(lastBuilt()!.modelId).toBe("deepseek-flash");
      expect(session.modelId).toBe("deepseek-flash");

      // A switch's rotation: the target, with its own vision answer and window-derived settings.
      const switched = await open({ provider: "anthropic", model_id: "claude-sonnet-4-6" });
      expect((switched.sessionMeta!.payload as { model_id: string }).model_id).toBe(
        "claude-sonnet-4-6",
      );
      expect(await keepsImage()).toBe(true);
      expect(lastBuilt()!.modelId).toBe("claude-sonnet-4-6");
      expect(lastBuilt()!.systemPrompt).toContain("claude-sonnet-4-6");
      // The Session's own answer follows the opened context.
      expect(session.provider).toBe("anthropic");
      expect(session.modelId).toBe("claude-sonnet-4-6");
    } finally {
      session.dispose();
    }
  });

  it("an open that fails leaves the running context in place: the Environment is equipped for it again and the next rotation keeps its model", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-open-fails");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      await bootstrapped(session);
      const { environment } = session as unknown as {
        environment: {
          listTools(): Promise<unknown>;
          reconfigure(update: { toolConfig: unknown }): void;
        };
      };
      const open = openerOf(session);
      const reconfigure = vi.spyOn(environment, "reconfigure");
      const target = { provider: "anthropic", model_id: "claude-sonnet-4-6" };

      // A plain rotation first, so the running context is one this opener equipped.
      await open();
      const running = reconfigure.mock.calls[0]![0].toolConfig;

      // The target assembles, the Environment is equipped for it, and then its toolset cannot
      // be resolved: the open fails.
      vi.spyOn(environment, "listTools").mockRejectedValueOnce(new Error("toolset unavailable"));
      await expect(open(target)).rejects.toThrow("toolset unavailable");
      expect(reconfigure).toHaveBeenCalledTimes(3);
      expect(reconfigure.mock.calls[1]![0].toolConfig).not.toBe(running);
      expect(reconfigure.mock.calls[2]![0].toolConfig).toBe(running);
      expect(session.modelId).toBe("deepseek-flash");

      // The running context is still the one a rotation re-assembles.
      const kept = await open();
      expect((kept.sessionMeta!.payload as { model_id: string }).model_id).toBe("deepseek-flash");
      expect(lastBuilt()!.modelId).toBe("deepseek-flash");

      // A target gone from the config by the time the context opens is a failure of the
      // switch, not its typed refusal: the refusal is the validation's answer, before any event.
      const gone = await open({ provider: "custom", model_id: "nobody-configured-this" }).catch(
        (e: unknown) => e,
      );
      expect(gone).toBeInstanceOf(Error);
      expect(gone).not.toBeInstanceOf(ModelSwitchRefusedError);
      expect((gone as Error).message).toMatch(/is not in the Project config/);
    } finally {
      session.dispose();
    }
  });

  it("an Agent State that stops parsing refuses a switch's context, while a rotation reopens the one in force until the file is fixed", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-unreadable");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const configFile = systemConfigPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
    const promptOf = () => (session.metaMessage.payload as { system_prompt: string }).system_prompt;
    try {
      await bootstrapped(session);
      const open = openerOf(session);
      const config = await fs.readFile(configFile, "utf8");
      const prompt = promptOf();
      const built = capturedLLMConfigs.list.length;
      await fs.writeFile(configFile, "");

      // A switch keeps the model it was on: the target's context is refused, nothing is built
      // for it, and the Session still describes the context that is running.
      await expect(open({ provider: "anthropic", model_id: "claude-sonnet-4-6" })).rejects.toThrow(
        "Invalid Agent State config",
      );
      expect(capturedLLMConfigs.list.length).toBe(built);
      expect(session.modelId).toBe("deepseek-flash");
      expect(promptOf()).toBe(prompt);

      // A rotation on the same file reopens what is running.
      await open();
      expect(lastBuilt()!.modelId).toBe("deepseek-flash");
      expect(lastBuilt()!.systemPrompt).toBe(prompt);

      // The file is read again at the next rotation: once it parses, the context is assembled
      // from it.
      await fs.writeFile(configFile, config);
      await fs.writeFile(agentsMdPath(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "FIXED");
      await open();
      expect(lastBuilt()!.systemPrompt).toContain("FIXED");
    } finally {
      stderr.mockRestore();
      session.dispose();
    }
  });
});

describe("Agent.createSession credential rule (a keyless gateway row never borrows a vendor key)", () => {
  it("refuses a keyless gateway preset before any client exists, even with OPENAI_API_KEY set", async () => {
    // stubProviderKeys has set OPENAI_API_KEY and friends: the pre-rule behaviour was to hand
    // MMSP no key and let its generic client read the variable — sending the user's
    // OpenAI key to the gateway. The row follows its gateway group's endpoint and holds no key.
    const preset = { provider: "tokendance", modelId: "glm-5.3" };
    expect(process.env.OPENAI_API_KEY).toBeDefined();
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-gateway-keyless");
    await fs.mkdir(ws, { recursive: true });
    await expect(
      agent.createSession({ workspaceDir: ws, provider: preset.provider, modelId: preset.modelId }),
    ).rejects.toThrow(/has no API key/);
    // No Session, so nothing to dispose; the same row with its own key is a normal Session
    // (an Agent reads the Project config when it is created, so a fresh one sees the key).
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: preset.provider,
      model_id: preset.modelId,
      api_key: "sk-gateway-own-key",
    });
    const keyed = await createAgent();
    const session = await keyed.createSession({
      workspaceDir: ws,
      provider: preset.provider,
      modelId: preset.modelId,
    });
    try {
      expect(session.provider).toBe(preset.provider);
    } finally {
      session.dispose();
    }
  });

  it("a model with no key of its own runs on its group's key, at the endpoint and on the protocol its group's table names", async () => {
    // What Connect writes: the key once, on the group — beside the endpoint and protocol a new
    // Project's file already gives TokenDance. The preset row stores none of the three.
    await setProviderConnection(tmpRoot, DEFAULT_PROJECT_ID, "tokendance", { api_key: "td-group" });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-group-key");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "tokendance",
      modelId: "glm-5.3",
    });
    try {
      await bootstrapped(session);
      const built = (capturedLLMConfigs.list as { modelId?: string }[]).filter(
        (c) => c.modelId === "glm-5.3",
      );
      expect(built.at(-1)).toMatchObject({
        apiKey: "td-group",
        baseUrl: "https://tokendance.space/gateway/v1",
        clientType: "openai-chat",
      });
    } finally {
      session.dispose();
    }
  });

  it("a model whose group's table names no endpoint or protocol is built with none: the catalog does not fill them in", async () => {
    // The user cleared TokenDance's endpoint and protocol and kept its key: the file now says
    // the row goes wherever MMSP routes its id, and that is what the Session is built with.
    await setProviderConnection(tmpRoot, DEFAULT_PROJECT_ID, "tokendance", {
      base_url: null,
      client_type: null,
      api_key: "td-group",
    });
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-group-cleared");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "tokendance",
      modelId: "glm-5.3",
    });
    try {
      await bootstrapped(session);
      const built = (
        capturedLLMConfigs.list as { modelId?: string; baseUrl?: string; clientType?: string }[]
      ).filter((c) => c.modelId === "glm-5.3");
      expect(built.at(-1)).toMatchObject({ apiKey: "td-group" });
      expect(built.at(-1)?.baseUrl).toBeUndefined();
      expect(built.at(-1)?.clientType).toBeUndefined();
    } finally {
      session.dispose();
    }
  });

  it("still lets a keyless vendor preset lean on the vendor's own variable", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-vendor-keyless");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "anthropic",
      modelId: "claude-sonnet-4-6",
    });
    try {
      expect(session.modelId).toBe("claude-sonnet-4-6");
    } finally {
      session.dispose();
    }
  });
});
