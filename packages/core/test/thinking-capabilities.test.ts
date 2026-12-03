/**
 * PRFC-0040 behavioural specification for Core's thinking capability model, single-pass 3-tier
 * preference resolution, deferred `Session.switchModel` pin clamping, and `run_subagent` child
 * capability clamping:
 *
 * - Given an unordered or duplicate thinking capability list, when `normalizeThinkingLevels` or
 *   `parseThinkingLevels` runs, then valid levels are deduplicated and ordered canonically
 *   (`["none", "low", "medium", "high", "xhigh", "max"]`) while `[]` is preserved.
 * - Given a requested thinking level and a model's `thinkingLevels`, when `clampThinkingLevel`
 *   runs, then `supported === undefined` leaves raw SDK calls unconstrained, `[]` or `undefined`
 *   preference omits `thinkingLevel`, `"none"` passes through on toggleable models and omits on
 *   mandatory-thinking models (never forcing `"low"`), and positive tiers clamp to positive tiers
 *   only with upward tie-breaking (never clamping down to `"none"`).
 * - Given the 3-tier preference chain (`Session -> Agent -> Project`), when a higher tier sets
 *   `"none"` and the active model is mandatory-thinking (`["low", "medium", "high"]`), then
 *   single-pass clamping yields `undefined` without re-falling back to lower tiers.
 * - Given a freshly initialized Agent and Project with no `thinking_level` configured, when a
 *   Session bootstraps, then `GenerativeModel` is constructed with `thinkingLevel: undefined`.
 * - Given a model without `thinking_levels` in `.project_config.toml`, when `AgentAssembly`
 *   supplies `resolveModelThinkingLevels`, then Core clamps against that baseline while an
 *   explicit `thinking_levels = []` in `.project_config.toml` overrides the hook.
 * - Given a Session that has run on model A (`["low", "medium", "high", "xhigh"]`) pinned to
 *   `"xhigh"`, when `Session.switchModel` compacts to model B (`["low", "medium", "high"]`),
 *   then the outgoing compaction request still uses `"xhigh"` on model A, and only once model B's
 *   context opens does `session.thinkingLevel` clamp to `"high"` (or stay `"xhigh"` if compaction
 *   is aborted).
 * - Given a Session pinned to `"none"` on a toggleable model, when `Session.switchModel` moves to
 *   a mandatory-thinking model, then the pin clears to `undefined` and `onPinChanged(undefined)`
 *   fires.
 * - Given a parent Session on `"none"` and a child Agent whose own `system_config.yaml` sets
 *   `thinking_level: "high"`, when `run_subagent` spawns on a mandatory-thinking model, then the
 *   parent's `"none"` clamps to `undefined` with `null` suppression so the child omits
 *   `thinkingLevel` instead of falling back to `"high"`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  POSITIVE_THINKING_LEVELS,
  addModel,
  clampThinkingLevel,
  createAgent,
  loadProjectConfig,
  normalizeThinkingLevels,
  parseThinkingLevels,
  resolveThinkingPreference,
  sameThinkingLevels,
  saveProjectConfig,
  userText,
} from "../src/index.js";
import type {
  EnvironmentConfig,
  EnvironmentServices,
  ThinkingLevelName,
} from "../src/interfaces/index.js";
import { systemConfigPath } from "../src/state/paths.js";
import { stubProviderKeys } from "./provider-keys.js";
import { seedProject } from "./seeded-project.js";

const capturedEnvServices = vi.hoisted(() => ({ list: [] as EnvironmentServices[] }));
vi.mock("../src/environment/index.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/environment/index.js")>();
  class CapturingEnvironment extends mod.Environment {
    constructor(config: EnvironmentConfig) {
      super(config);
      if (config.services) capturedEnvServices.list.push(config.services);
    }
  }
  return { ...mod, Environment: CapturingEnvironment };
});

const capturedLLMConfigs = vi.hoisted(() => ({
  list: [] as Array<{
    modelId: string;
    thinkingLevel?: ThinkingLevelName;
    thinkingSummary?: boolean;
  }>,
}));

const scriptedProvider = vi.hoisted(() => {
  const state = {
    replies: null as string[] | null,
    requests: [] as Array<{
      modelId: string;
      thinkingLevel?: ThinkingLevelName;
      thinkingSummary?: boolean;
    }>,
    beforeStream: null as
      | ((meta: {
          modelId: string;
          thinkingLevel?: ThinkingLevelName;
          signal?: AbortSignal;
        }) => Promise<void>)
      | null,
  };
  const install = (
    model: unknown,
    config: { modelId: string; thinkingLevel?: ThinkingLevelName; thinkingSummary?: boolean },
  ): void => {
    const client = (model as { client: { _client: { _streamingResponseInternal: unknown } } })
      .client._client;
    client._streamingResponseInternal = async function* (options: {
      thinkingLevel?: string;
      config?: { thinking_level?: string; thinking_summary?: boolean };
      signal?: AbortSignal;
    }) {
      const wireLevel =
        options.config !== undefined
          ? (options.config.thinking_level?.toLowerCase() as ThinkingLevelName | undefined)
          : ((options.thinkingLevel as ThinkingLevelName | undefined) ?? config.thinkingLevel);
      state.requests.push({
        modelId: config.modelId,
        thinkingLevel: wireLevel,
        thinkingSummary: options.config?.thinking_summary,
      });
      if (state.beforeStream !== null) {
        await state.beforeStream({
          modelId: config.modelId,
          thinkingLevel: wireLevel,
          signal: options.signal,
        });
      }
      const text = state.replies?.shift() ?? "ok";
      const usage = (prompt: number | null, response: number | null) => ({
        cached_tokens: prompt === null ? null : 0,
        prompt_tokens: prompt,
        thoughts_tokens: null,
        response_tokens: response,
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
      const summary = {
        modelId: config.modelId,
        thinkingLevel: config.thinkingLevel,
        ...(config.thinkingSummary !== undefined
          ? { thinkingSummary: config.thinkingSummary }
          : {}),
      };
      capturedLLMConfigs.list.push(summary);
      if (scriptedProvider.state.replies !== null || scriptedProvider.state.beforeStream !== null) {
        scriptedProvider.install(this, summary);
      }
    }
  }
  return { ...mod, GenerativeModel: CapturingGenerativeModel };
});

async function drain(gen: AsyncIterable<AmspRecord>): Promise<AmspRecord[]> {
  const out: AmspRecord[] = [];
  for await (const m of gen) out.push(m);
  return out;
}

async function setAgentThinking(
  root: string,
  agentId: string,
  level: ThinkingLevelName | undefined,
): Promise<void> {
  const file = systemConfigPath(root, DEFAULT_PROJECT_ID, agentId);
  const parsed = (parseYaml(await fs.readFile(file, "utf8")) ?? {}) as Record<string, unknown>;
  if (level === undefined) {
    delete parsed.model;
  } else {
    parsed.model = { ...((parsed.model as Record<string, unknown>) ?? {}), thinking_level: level };
  }
  await fs.writeFile(file, stringifyYaml(parsed), "utf8");
}

describe("PRFC-0040 thinking capability normalization & clamping", () => {
  it("normalizes capability lists into canonical rank order and preserves empty non-reasoning sets", () => {
    expect(POSITIVE_THINKING_LEVELS).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(normalizeThinkingLevels(["max", "low", "none", "low", "bogus", 42])).toEqual([
      "none",
      "low",
      "max",
    ]);
    expect(parseThinkingLevels([])).toEqual([]);
    expect(parseThinkingLevels("high")).toBeUndefined();
    expect(sameThinkingLevels(["high", "none"], ["none", "high"])).toBe(true);
    expect(sameThinkingLevels([], undefined)).toBe(false);
  });

  it("clamps positive tiers to positive tiers with upward tie-break and never forces 'none' to 'low'", () => {
    // Raw SDK caller without capability metadata: unconstrained.
    expect(clampThinkingLevel("xhigh", undefined)).toBe("xhigh");
    expect(clampThinkingLevel("none", undefined)).toBe("none");

    // Non-reasoning model (`[]`) or unconfigured preference (`undefined`): omit on wire.
    expect(clampThinkingLevel("high", [])).toBeUndefined();
    expect(clampThinkingLevel("none", [])).toBeUndefined();
    expect(clampThinkingLevel(undefined, ["none", "low", "medium", "high"])).toBeUndefined();

    // `"none"` passes through on toggleable models and omits on mandatory-thinking models.
    expect(clampThinkingLevel("none", ["none", "low", "medium", "high"])).toBe("none");
    expect(clampThinkingLevel("none", ["low", "medium", "high"])).toBeUndefined();

    // Positive tiers clamp only among positive tiers, breaking ties upward.
    expect(clampThinkingLevel("medium", ["low", "high", "max"])).toBe("high");
    expect(clampThinkingLevel("xhigh", ["low", "medium", "high"])).toBe("high");
    expect(clampThinkingLevel("low", ["none", "high"])).toBe("high");
    expect(clampThinkingLevel("low", ["none"])).toBeUndefined();
  });

  it("resolves Session -> Agent -> Project in a single pass without falling back on mandatory-thinking 'none'", () => {
    const mandatory: ThinkingLevelName[] = ["low", "medium", "high"];
    const toggleable: ThinkingLevelName[] = ["none", "low", "medium", "high"];

    expect(
      resolveThinkingPreference({
        agentLevel: "none",
        projectLevel: "high",
        supported: mandatory,
      }),
    ).toBeUndefined();
    expect(
      resolveThinkingPreference({
        sessionPin: "none",
        agentLevel: "high",
        projectLevel: "medium",
        supported: mandatory,
      }),
    ).toBeUndefined();
    expect(
      resolveThinkingPreference({
        agentLevel: "none",
        projectLevel: "high",
        supported: toggleable,
      }),
    ).toBe("none");
    expect(
      resolveThinkingPreference({
        sessionPin: null,
        agentLevel: "high",
        projectLevel: "medium",
        supported: mandatory,
      }),
    ).toBeUndefined();
  });
});

describe("PRFC-0040 Agent & Session runtime thinking resolution", () => {
  let tmpRoot: string;
  let prevHome: string | undefined;
  let restoreKeys: () => void;

  beforeEach(async () => {
    prevHome = process.env.PENGUIN_HOME;
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-thinking-"));
    process.env.PENGUIN_HOME = tmpRoot;
    restoreKeys = stubProviderKeys();
    capturedEnvServices.list.length = 0;
    capturedLLMConfigs.list.length = 0;
    scriptedProvider.state.replies = null;
    scriptedProvider.state.requests.length = 0;
    scriptedProvider.state.beforeStream = null;
    await seedProject(tmpRoot);
  });

  afterEach(async () => {
    restoreKeys();
    if (prevHome === undefined) delete process.env.PENGUIN_HOME;
    else process.env.PENGUIN_HOME = prevHome;
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("leaves thinkingLevel undefined on a freshly initialized Agent and Project", async () => {
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-unconfigured");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({ workspaceDir: ws });
    try {
      scriptedProvider.state.replies = ["hello"];
      await drain(session.run([userText("hi")]));
      expect(session.thinkingLevel).toBeUndefined();
      expect(capturedLLMConfigs.list.at(-1)?.thinkingLevel).toBeUndefined();
    } finally {
      session.dispose();
    }
  });

  it("applies single-pass clamping across Project/Agent/Session tiers and honors resolveModelThinkingLevels", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "mandatory-reasoner",
      api_key: "sk-test",
      base_url: "https://example.invalid/v1",
      client_type: "openai-responses",
      thinking_levels: ["low", "medium", "high"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "deepseek",
      model_id: "toggle-reasoner",
      api_key: "sk-test",
      base_url: "https://example.invalid/v1",
      client_type: "openai-chat",
      thinking_levels: ["none", "max"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "plain-non-reasoner",
      api_key: "sk-test",
      base_url: "https://example.invalid/v1",
      client_type: "openai-chat",
      thinking_levels: [],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "hook-derived-model",
      api_key: "sk-test",
      base_url: "https://example.invalid/v1",
      client_type: "openai-responses",
    });

    const cfg = await loadProjectConfig(tmpRoot, DEFAULT_PROJECT_ID);
    cfg.default_chat = { thinking_level: "high" };
    await saveProjectConfig(tmpRoot, DEFAULT_PROJECT_ID, cfg);

    // Agent = "none", Project = "high": mandatory-thinking model receives undefined (no fallback to "high"!),
    // while toggleable model receives "none".
    await createAgent();
    await setAgentThinking(tmpRoot, DEFAULT_AGENT_ID, "none");

    const agent = await createAgent({
      assembly: {
        resolveModelThinkingLevels: ({ clientType }) =>
          clientType === "openai-responses" ? ["low", "high"] : undefined,
      },
    });
    const ws = path.join(tmpRoot, "ws-tiers");
    await fs.mkdir(ws, { recursive: true });

    const sMandatory = await agent.createSession({
      workspaceDir: ws,
      provider: "openai",
      modelId: "mandatory-reasoner",
    });
    const sToggle = await agent.createSession({
      workspaceDir: ws,
      provider: "deepseek",
      modelId: "toggle-reasoner",
    });
    const sPinnedPlain = await agent.createSession({
      workspaceDir: ws,
      provider: "openai",
      modelId: "plain-non-reasoner",
      thinkingLevel: "high",
    });
    const sHookDerived = await agent.createSession({
      workspaceDir: ws,
      provider: "openai",
      modelId: "hook-derived-model",
      thinkingLevel: "medium",
    });
    try {
      scriptedProvider.state.replies = ["1", "2", "3", "4"];
      await drain(sMandatory.run([userText("run 1")]));
      expect(capturedLLMConfigs.list.at(-1)).toEqual({
        modelId: "mandatory-reasoner",
        thinkingLevel: undefined,
      });

      await drain(sToggle.run([userText("run 2")]));
      expect(capturedLLMConfigs.list.at(-1)).toEqual({
        modelId: "toggle-reasoner",
        thinkingLevel: "none",
      });

      // Explicit `thinking_levels = []` in .project_config.toml overrides protocol hook and omits thinking + summary.
      await drain(sPinnedPlain.run([userText("run 3")]));
      expect(capturedLLMConfigs.list.at(-1)).toEqual({
        modelId: "plain-non-reasoner",
        thinkingLevel: undefined,
        thinkingSummary: false,
      });

      // Hook-derived `["low", "high"]` clamps `"medium"` upward to `"high"`.
      await drain(sHookDerived.run([userText("run 4")]));
      expect(capturedLLMConfigs.list.at(-1)).toEqual({
        modelId: "hook-derived-model",
        thinkingLevel: "high",
      });
    } finally {
      sMandatory.dispose();
      sToggle.dispose();
      sPinnedPlain.dispose();
      sHookDerived.dispose();
    }
  });

  it("defers pin clamping during compacting switchModel until the target context opens, and preserves the pin on abort", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "wide-model",
      api_key: "sk-wide",
      base_url: "https://example.invalid/v1",
      client_type: "openai-chat",
      thinking_levels: ["low", "medium", "high", "xhigh"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "anthropic",
      model_id: "capped-model",
      api_key: "sk-capped",
      base_url: "https://example.invalid/v1",
      client_type: "openai-chat",
      thinking_levels: ["low", "medium", "high"],
    });

    const pinChanges: Array<ThinkingLevelName | undefined> = [];
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-defer");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "openai",
      modelId: "wide-model",
      thinkingLevel: "xhigh",
      onPinChanged: (lvl) => pinChanges.push(lvl),
    });

    try {
      scriptedProvider.state.replies = ["First answer."];
      await drain(session.run([userText("Turn 1")]));
      expect(session.thinkingLevel).toBe("xhigh");

      // 1. Aborted compaction during switchModel must leave both model and pin untouched (`"xhigh"`).
      const abortController = new AbortController();
      scriptedProvider.state.beforeStream = async ({ signal }) => {
        abortController.abort();
        await new Promise<void>((resolve) => {
          if (!signal || signal.aborted) {
            resolve();
            return;
          }
          signal.addEventListener("abort", () => resolve(), { once: true });
        });
        throw new DOMException("Aborted", "AbortError");
      };
      await drain(
        session.switchModel({
          provider: "anthropic",
          modelId: "capped-model",
          signal: abortController.signal,
        }),
      );
      expect(session.modelId).toBe("wide-model");
      expect(session.thinkingLevel).toBe("xhigh");
      expect(pinChanges).toEqual([]);

      // 2. Completed compacting switchModel runs compaction on wide-model with `"xhigh"`, then clamps pin to `"high"`.
      let pinObservedDuringCompaction: ThinkingLevelName | undefined;
      scriptedProvider.state.beforeStream = async () => {
        if (pinObservedDuringCompaction === undefined) {
          pinObservedDuringCompaction = session.thinkingLevel;
        }
      };
      scriptedProvider.state.replies = ["[summary]condensed[/summary]", "Second answer."];
      scriptedProvider.state.requests.length = 0;

      await drain(session.switchModel({ provider: "anthropic", modelId: "capped-model" }));
      expect(pinObservedDuringCompaction).toBe("xhigh");
      expect(scriptedProvider.state.requests[0]).toEqual({
        modelId: "wide-model",
        thinkingLevel: "xhigh",
        thinkingSummary: true,
      });
      expect(session.modelId).toBe("capped-model");
      expect(session.thinkingLevel).toBe("high");
      expect(pinChanges).toEqual(["high"]);

      scriptedProvider.state.beforeStream = null;
      await drain(session.run([userText("Turn 2")]));
      expect(capturedLLMConfigs.list.at(-1)).toEqual({
        modelId: "capped-model",
        thinkingLevel: "high",
      });
    } finally {
      session.dispose();
    }
  });

  it("clears a 'none' pin to undefined when switching to a mandatory-thinking model", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "deepseek",
      model_id: "toggle-source",
      api_key: "sk-toggle",
      base_url: "https://example.invalid/v1",
      client_type: "openai-chat",
      thinking_levels: ["none", "low", "medium", "high"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "mandatory-target",
      api_key: "sk-mandatory",
      base_url: "https://example.invalid/v1",
      client_type: "openai-responses",
      thinking_levels: ["low", "medium", "high"],
    });

    const pinChanges: Array<ThinkingLevelName | undefined> = [];
    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-switch-none");
    await fs.mkdir(ws, { recursive: true });
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "deepseek",
      modelId: "toggle-source",
      thinkingLevel: "none",
      onPinChanged: (lvl) => pinChanges.push(lvl),
    });

    try {
      // Never-ran switch reassembles immediately and clears the incompatible `"none"` pin.
      await drain(session.switchModel({ provider: "openai", modelId: "mandatory-target" }));
      expect(session.modelId).toBe("mandatory-target");
      expect(session.thinkingLevel).toBeUndefined();
      expect(pinChanges).toEqual([undefined]);
    } finally {
      session.dispose();
    }
  });

  it("clamps run_subagent child thinkingLevel and suppresses child Agent fallback when parent 'none' clamps to undefined", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "deepseek",
      model_id: "parent-toggle",
      api_key: "sk-parent",
      base_url: "https://example.invalid/v1",
      client_type: "openai-chat",
      thinking_levels: ["none", "low", "medium", "high"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "child-mandatory",
      api_key: "sk-child",
      base_url: "https://example.invalid/v1",
      client_type: "openai-responses",
      thinking_levels: ["low", "medium", "high"],
    });

    // Provision a child Agent with its own `model.thinking_level: "high"`.
    await createAgent({ agentId: "worker_child" });
    await setAgentThinking(tmpRoot, "worker_child", "high");

    const parentAgent = await createAgent();
    const ws = path.join(tmpRoot, "ws-subagent");
    await fs.mkdir(ws, { recursive: true });
    const parentSession = await parentAgent.createSession({
      workspaceDir: ws,
      provider: "deepseek",
      modelId: "parent-toggle",
      thinkingLevel: "none",
    });

    try {
      const runner = capturedEnvServices.list.at(-1)!.subagentRunner!;

      // Parent is `"none"`, child targets `child-mandatory` (`["low", "medium", "high"]`) without explicit `thinkingLevel`:
      // `"none"` clamps to `undefined`, and `null` suppression prevents `worker_child`'s `thinking_level: "high"` from taking over.
      const childFromNone = await runner.spawn({
        agentId: "worker_child",
        provider: "openai",
        modelId: "child-mandatory",
      });
      try {
        scriptedProvider.state.replies = ["child done"];
        await drain(childFromNone.run({ messages: [userText("do subtask")] }));
        expect(capturedLLMConfigs.list.at(-1)).toEqual({
          modelId: "child-mandatory",
          thinkingLevel: undefined,
        });
      } finally {
        childFromNone.dispose();
      }

      // Explicit `thinkingLevel: "xhigh"` clamps to `child-mandatory`'s ceiling (`"high"`).
      const childFromXhigh = await runner.spawn({
        agentId: "worker_child",
        provider: "openai",
        modelId: "child-mandatory",
        thinkingLevel: "xhigh",
      });
      try {
        scriptedProvider.state.replies = ["child done 2"];
        await drain(childFromXhigh.run({ messages: [userText("do subtask 2")] }));
        expect(capturedLLMConfigs.list.at(-1)).toEqual({
          modelId: "child-mandatory",
          thinkingLevel: "high",
        });
      } finally {
        childFromXhigh.dispose();
      }

      // Spawn suppressed (`"none"` on mandatory-thinking child), pin to `"low"`, then clear (`undefined`):
      // clearing restores inheritance of `worker_child`'s configured `"high"`.
      const childCleared = await runner.spawn({
        agentId: "worker_child",
        provider: "openai",
        modelId: "child-mandatory",
        thinkingLevel: "none",
      });
      try {
        childCleared.setThinkingLevel?.("low");
        childCleared.setThinkingLevel?.(undefined);
        scriptedProvider.state.replies = ["child inherited"];
        await drain(childCleared.run({ messages: [userText("do subtask 3")] }));
        expect(scriptedProvider.state.requests.at(-1)).toEqual({
          modelId: "child-mandatory",
          thinkingLevel: "high",
          thinkingSummary: true,
        });
      } finally {
        childCleared.dispose();
      }
    } finally {
      parentSession.dispose();
    }
  });

  // Given: a Session created pinned to `high` with no Agent or Project default, plus a non-reasoning model (`[]`)
  // When:  clearing `session.thinkingLevel = undefined` after Turn 1, aborting a zero-turn switch, or generating a title on `[]`
  // Then:  Turn 2 omits `thinking_level` on the wire, an aborted zero-turn switch preserves model + `xhigh` pin, and bare LLMs on `[]` omit `thinkingLevel`
  it("omits wire effort after clearing a live pin, keeps pin on aborted zero-turn switch, and respects [] on bare LLMs", async () => {
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "gpt-5.4",
      api_key: "sk-test",
      base_url: "https://example.invalid/v1",
      client_type: "openai-responses",
      thinking_levels: ["none", "low", "medium", "high", "xhigh"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "openai",
      model_id: "gpt-limited",
      api_key: "sk-test",
      base_url: "https://example.invalid/v1",
      client_type: "openai-responses",
      thinking_levels: ["low", "high"],
    });
    await addModel(tmpRoot, DEFAULT_PROJECT_ID, {
      provider: "custom",
      model_id: "plain-chat",
      client_type: "openai-responses",
      base_url: "https://example.invalid/v1",
      api_key: "sk-test",
      thinking_levels: [],
    });

    const agent = await createAgent();
    const ws = path.join(tmpRoot, "ws-wire");
    await fs.mkdir(ws, { recursive: true });

    // 1. Clearing a live Session pin with no Agent/Project default omits `thinking_level` on MMSP's wire config.
    const session = await agent.createSession({
      workspaceDir: ws,
      provider: "openai",
      modelId: "gpt-5.4",
      thinkingLevel: "high",
    });
    try {
      scriptedProvider.state.replies = ["turn 1", "turn 2"];
      await drain(session.run([userText("first")]));
      expect(scriptedProvider.state.requests.at(-1)?.thinkingLevel).toBe("high");

      session.thinkingLevel = undefined;
      await drain(session.run([userText("second")]));
      expect(scriptedProvider.state.requests.at(-1)?.thinkingLevel).toBeUndefined();
    } finally {
      session.dispose();
    }

    // 2. An already-aborted zero-turn model switch returns "aborted" without committing or clamping `xhigh`.
    const zeroTurn = await agent.createSession({
      workspaceDir: ws,
      provider: "openai",
      modelId: "gpt-5.4",
      thinkingLevel: "xhigh",
    });
    try {
      const abort = new AbortController();
      abort.abort();
      const gen = zeroTurn.switchModel({
        provider: "openai",
        modelId: "gpt-limited",
        signal: abort.signal,
      });
      let step = await gen.next();
      while (!step.done) step = await gen.next();
      expect(step.value).toBe("aborted");
      expect(zeroTurn.modelId).toBe("gpt-5.4");
      expect(zeroTurn.thinkingLevel).toBe("xhigh");
    } finally {
      zeroTurn.dispose();
    }

    // 3. Bare/title LLM construction (during createSession validation) and live turns on a
    // `thinking_levels = []` model omit BOTH `thinking_level` and `thinking_summary` on the wire
    // so third-party relays (e.g. `ant-messages`) never synthesize an adaptive thinking block.
    capturedLLMConfigs.list.length = 0;
    const plainSession = await agent.createSession({
      workspaceDir: ws,
      provider: "custom",
      modelId: "plain-chat",
    });
    expect(capturedLLMConfigs.list.at(-1)).toEqual({
      modelId: "plain-chat",
      thinkingLevel: undefined,
      thinkingSummary: false,
    });
    try {
      scriptedProvider.state.replies = ["plain reply"];
      await drain(plainSession.run([userText("hello plain")]));
      const plainWire = scriptedProvider.state.requests.at(-1);
      expect(plainWire?.modelId).toBe("plain-chat");
      expect(plainWire?.thinkingLevel).toBeUndefined();
      expect(plainWire?.thinkingSummary).toBeUndefined();
    } finally {
      plainSession.dispose();
    }
  });
});
