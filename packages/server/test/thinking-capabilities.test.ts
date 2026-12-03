/**
 * PRFC-0040 server, catalog, and CLI behavioural specification:
 *
 * - Given MMSP client types, vLLM chat-template profiles, and Mistral's `openai-chat` host, when
 *   `protocolThinkingLevels` and `effectiveThinkingLevels` resolve capabilities, then protocol
 *   baselines match MMSP wire behavior and explicit `thinkingLevels` (including `[]`) override the
 *   baseline in canonical order.
 * - Given `GET|PUT /api/projects/:p/models`, when `thinkingLevels` is written, omitted, set to `[]`,
 *   or cleared with `null`, then `.project_config.toml` persists normalized `thinking_levels`,
 *   preserves it across partial edits, deletes it on `null`, and rejects malformed arrays with 400.
 * - Given `penguin config model add`, when `--thinking-levels` or `--clear-thinking-levels` is
 *   passed, then `.project_config.toml` records or clears `thinking_levels` and rejects conflicting
 *   or group-only invocations.
 * - Given `PUT /api/projects/:p/agents/:a/config`, when `config.model.thinkingLevel: null` is sent,
 *   then `thinking_level` is removed from `system_config.yaml`, whereas omitting `thinkingLevel`
 *   preserves the stored value.
 * - Given `POST /api/projects/:p/agents/:a/sessions`, `PATCH /api/sessions/:id`, and never-ran
 *   `POST /api/sessions/:id/switch-model`, when explicit thinking levels are validated or switched,
 *   then unsupported levels fail fast with `400 invalid_thinking_level`, `null` clears the DB pin,
 *   and switching models clamps or clears the stored pin.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";
import {
  effectiveThinkingLevels,
  protocolThinkingLevels,
} from "@prismshadow/penguin-library-model/model-catalog/client-protocols";
import {
  MODEL_CATALOG,
  providerClientType,
  providerInfo,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import {
  catalogModelEntries,
  presetProviderTable,
  presetThinkingLevelsFor,
} from "@prismshadow/penguin-library-model/model-catalog/seed";
import { planModelSync } from "@prismshadow/penguin-library-machine/models-sync";
import type {
  ErrorBody,
  ModelsResponse,
  ProjectCreateResponse,
  SessionCreateResponse,
  SessionResponse,
} from "../src/api/types.js";
import { registerConfigCommand } from "../src/cli/commands/config.js";
import { getMessages } from "../src/cli/i18n.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

async function runConfigModel(args: string[]): Promise<{ out: string; err: string; code: number }> {
  const program = new Command();
  program.exitOverride();
  registerConfigCommand(program.command("config"), getMessages("en"));
  const out: string[] = [];
  const err: string[] = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err.push(String(chunk));
    return true;
  });
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(["node", "penguin", "config", "model", ...args]);
    return { out: out.join(""), err: err.join(""), code: Number(process.exitCode ?? 0) };
  } catch (e) {
    const exitCode = (e as { exitCode?: number }).exitCode;
    return { out: out.join(""), err: err.join(""), code: exitCode || 1 };
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    process.exitCode = prevExitCode;
  }
}

describe("protocolThinkingLevels & effectiveThinkingLevels", () => {
  it("defaults generic relays and custom-baseUrl official routes to [], keeps official defaults, vLLM profiles, Mistral host, and explicit opt-in", () => {
    // Generic / third-party relay protocols default to opt-in `[]`.
    expect(protocolThinkingLevels("custom-resp", "openai-responses")).toEqual([]);
    expect(protocolThinkingLevels("custom-chat", "openai-chat")).toEqual([]);
    expect(protocolThinkingLevels("custom-genai", "google-genai")).toEqual([]);
    expect(protocolThinkingLevels("custom-ant", "ant-messages")).toEqual([]);
    expect(protocolThinkingLevels("custom-mmsp", "mmsp")).toEqual([]);
    expect(protocolThinkingLevels("text-embedding-3-large", "openai-embedding")).toEqual([]);

    // Official vendor clients keep their vendor baseline on unset or official default endpoints,
    // and fall back to `[]` when pointed at a custom third-party proxy `baseUrl`.
    expect(protocolThinkingLevels("gpt-6-astra")).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
    expect(
      protocolThinkingLevels("gpt-6-astra", "openai-official", "https://api.openai.com/v1/"),
    ).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(
      protocolThinkingLevels("gpt-6-astra", "openai-official", "https://proxy.example.com/v1"),
    ).toEqual([]);
    expect(
      protocolThinkingLevels("claude-opus-5-5", "anthropic-official", "https://proxy.example.com"),
    ).toEqual([]);
    expect(
      protocolThinkingLevels(
        "gemini-4-argon",
        "google-official",
        "https://opencode.ai/inference/go/google",
      ),
    ).toEqual([]);
    expect(
      protocolThinkingLevels("deepseek-flash", "deepseek-official", "https://relay.example.com"),
    ).toEqual([]);

    // Mistral host exception on `openai-chat` and matched vLLM chat-template profiles.
    expect(
      protocolThinkingLevels("magistral-medium", "openai-chat", "https://api.mistral.ai/v1"),
    ).toEqual(["low", "high", "xhigh", "max"]);
    expect(protocolThinkingLevels("Qwen/Qwen3.5-9B", "openai-chat-vllm-adapter")).toEqual([
      "none",
      "medium",
    ]);
    expect(protocolThinkingLevels("Qwen/Qwen3.8-27B", "openai-chat-vllm-adapter")).toEqual([
      "none",
      "low",
      "medium",
      "xhigh",
    ]);
    expect(
      protocolThinkingLevels("deepseek-ai/DeepSeek-V4-Pro", "openai-chat-vllm-adapter"),
    ).toEqual(["none", "high", "max"]);
    expect(protocolThinkingLevels("meta-llama/Llama-3.3-70B", "openai-chat-vllm-adapter")).toEqual(
      [],
    );

    // Explicit user opt-in (including `[]`) wins over protocol baselines and normalizes order.
    expect(
      effectiveThinkingLevels({
        modelId: "custom-resp",
        clientType: "openai-responses",
        thinkingLevels: ["high", "low"],
      }),
    ).toEqual(["low", "high"]);
    expect(
      effectiveThinkingLevels({
        modelId: "custom-resp",
        clientType: "openai-responses",
        thinkingLevels: ["xhigh", "none", "low"],
      }),
    ).toEqual(["none", "low", "xhigh"]);
    expect(
      effectiveThinkingLevels({
        modelId: "gpt-6-astra",
        clientType: "openai-official",
        thinkingLevels: [],
      }),
    ).toEqual([]);
  });

  it("preserves exact thinkingLevels on every seeded catalog reasoning model and does not seed onto custom proxies", () => {
    const groups = presetProviderTable();
    const seeded = catalogModelEntries(groups);
    for (let i = 0; i < MODEL_CATALOG.length; i += 1) {
      const cat = MODEL_CATALOG[i]!;
      const row = seeded[i]!;
      const group = groups[row.provider];
      const resolved = effectiveThinkingLevels({
        modelId: row.model_id,
        clientType: row.client_type ?? group?.client_type,
        baseUrl: row.base_url ?? group?.base_url,
        ...(row.thinking_levels !== undefined ? { thinkingLevels: row.thinking_levels } : {}),
      });
      if (cat.thinkingLevels !== undefined) {
        expect(resolved, `${cat.provider}/${cat.modelId}`).toEqual([...cat.thinkingLevels]);
      } else {
        expect(resolved, `${cat.provider}/${cat.modelId}`).toEqual([]);
      }
      // Also verify every catalog model routed through a gateway/custom-endpoint retains explicit tiers.
      const ct = cat.clientType ?? providerClientType(cat.provider);
      const bu = cat.baseUrl ?? providerInfo(cat.provider)?.gatewayBaseUrl;
      if (cat.provider === "opencode-go" && cat.modelId === "gemini-4-argon") {
        expect(row.thinking_levels).toEqual(["low", "medium", "high"]);
        expect(protocolThinkingLevels(cat.modelId, ct, bu)).toEqual([]);
      }
    }

    // Spot-check key gateway/relay reasoning presets explicitly so deleting declarations cannot pass.
    const resolvedByKey = new Map<string, readonly string[]>();
    for (let i = 0; i < MODEL_CATALOG.length; i += 1) {
      const cat = MODEL_CATALOG[i]!;
      const row = seeded[i]!;
      const group = groups[row.provider];
      resolvedByKey.set(
        `${cat.provider}/${cat.modelId}`,
        effectiveThinkingLevels({
          modelId: row.model_id,
          clientType: row.client_type ?? group?.client_type,
          baseUrl: row.base_url ?? group?.base_url,
          ...(row.thinking_levels !== undefined ? { thinkingLevels: row.thinking_levels } : {}),
        }),
      );
    }
    expect(resolvedByKey.get("openrouter/google/gemini-4-argon")).toEqual([
      "low",
      "medium",
      "high",
    ]);
    expect(resolvedByKey.get("opencode-go/gemini-4-argon")).toEqual(["low", "medium", "high"]);
    expect(resolvedByKey.get("opencode-go/claude-haiku-5-5")).toEqual([
      "none",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
    expect(resolvedByKey.get("tokendance/hy4")).toEqual(["low", "medium", "high"]);
    expect(resolvedByKey.get("custom/Atria-Dawn")).toEqual([
      "none",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);

    // Re-adding a catalog model pointed at a third-party proxy or different routed client does not
    // auto-seed vendor tiers; supported aliases routing to the same client still match.
    expect(
      presetThinkingLevelsFor(
        "openai",
        "gpt-6-luna",
        "openai-official",
        "https://proxy.example.com/v1",
      ),
    ).toBeUndefined();
    expect(presetThinkingLevelsFor("openai", "gpt-6-astra", "ant-messages")).toBeUndefined();
    expect(
      presetThinkingLevelsFor("openrouter", "google/gemini-4-argon", "openai-responses"),
    ).toBeUndefined();
    expect(
      presetThinkingLevelsFor(
        "openrouter",
        "google/gemini-4-argon",
        "openai-responses",
        "https://proxy.example.com/v1",
      ),
    ).toBeUndefined();
    expect(
      presetThinkingLevelsFor(
        "opencode-go",
        "gemini-4-argon",
        "gemini-official",
        "https://opencode.ai/inference/go/google",
      ),
    ).toEqual(["low", "medium", "high"]);
    // Pointed at its catalog endpoint, OpenRouter's reasoning preset seeds its explicit tiers.
    expect(
      presetThinkingLevelsFor(
        "openrouter",
        "google/gemini-4-argon",
        "openai-responses",
        "https://openrouter.ai/api/v1",
      ),
    ).toEqual(["low", "medium", "high"]);
  });
});

describe("PRFC-0040 server HTTP & CLI thinking capabilities", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;
  let projects = 0;

  beforeAll(async () => {
    t = await createTestApp();
    const user = await provisionUser(t.app, "owner_think");
    owner = apiClient(t.app, user.cookie);
  });

  afterAll(async () => {
    await t.cleanup();
  });

  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", {
        projectId: `owner_think-p_${projects}`,
        name: "Thinking Project",
      })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });

  it("persists, preserves, empties, and clears thinking_levels via GET|PUT /api/projects/:p/models", async () => {
    const put1 = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "hybrid-model",
          baseUrl: "https://example.invalid/v1",
          apiKey: "sk-hybrid",
          clientType: "openai-responses",
          thinkingLevels: ["high", "none", "low", "high"],
        },
        {
          provider: "custom",
          modelId: "plain-model",
          baseUrl: "https://example.invalid/v1",
          apiKey: "sk-plain",
          clientType: "openai-responses",
          thinkingLevels: [],
        },
      ],
    });
    expect(put1.status).toBe(200);
    const body1 = (await put1.json()) as ModelsResponse;
    const hybrid1 = body1.models.find((m) => m.modelId === "hybrid-model")!;
    const plain1 = body1.models.find((m) => m.modelId === "plain-model")!;
    expect(hybrid1.thinkingLevels).toEqual(["none", "low", "high"]);
    expect(hybrid1.configuredThinkingLevels).toEqual(["none", "low", "high"]);
    expect(hybrid1.supportsThinkingOff).toBe(true);
    expect(plain1.thinkingLevels).toEqual([]);
    expect(plain1.configuredThinkingLevels).toEqual([]);
    expect(plain1.supportsThinkingOff).toBe(false);

    // Omitting `thinkingLevels` on a subsequent PUT preserves the stored `thinking_levels` array.
    const put2 = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "hybrid-model",
          displayName: "Hybrid Renamed",
          baseUrl: "https://example.invalid/v1",
          clientType: "openai-responses",
        },
      ],
    });
    expect(put2.status).toBe(200);
    const hybrid2 = ((await put2.json()) as ModelsResponse).models[0]!;
    expect(hybrid2.configuredThinkingLevels).toEqual(["none", "low", "high"]);
    expect(hybrid2.thinkingLevels).toEqual(["none", "low", "high"]);

    // `thinkingLevels: null` deletes `thinking_levels` from `.project_config.toml` and restores protocol baseline (`[]` on `openai-responses`).
    const put3 = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "hybrid-model",
          baseUrl: "https://example.invalid/v1",
          clientType: "openai-responses",
          thinkingLevels: null,
        },
      ],
    });
    expect(put3.status).toBe(200);
    const hybrid3 = ((await put3.json()) as ModelsResponse).models[0]!;
    expect(hybrid3.configuredThinkingLevels).toBeUndefined();
    expect(hybrid3.thinkingLevels).toEqual([]);
    expect(hybrid3.supportsThinkingOff).toBe(false);

    const tomlPath = path.join(t.root, "projects", projectId, ".project_config.toml");
    const parsedToml = parseToml(await fs.readFile(tomlPath, "utf8")) as {
      models: Array<Record<string, unknown>>;
    };
    expect("thinking_levels" in parsedToml.models[0]!).toBe(false);

    // Invalid `thinkingLevels` payloads return 400.
    const badElem = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "hybrid-model",
          baseUrl: "https://example.invalid/v1",
          clientType: "openai-responses",
          thinkingLevels: ["low", "turbo"],
        },
      ],
    });
    expect(badElem.status).toBe(400);
    const badShape = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "hybrid-model",
          baseUrl: "https://example.invalid/v1",
          clientType: "openai-responses",
          thinkingLevels: "high",
        },
      ],
    });
    expect(badShape.status).toBe(400);
  });

  it("supports --thinking-levels and --clear-thinking-levels on `penguin config model add`", async () => {
    const addRes = await runConfigModel([
      "add",
      "--root",
      t.root,
      "--project-id",
      projectId,
      "--provider",
      "custom",
      "--model-id",
      "cli-model",
      "--base-url",
      "https://example.invalid/v1",
      "--client-type",
      "openai-responses",
      "--thinking-levels",
      "xhigh,none,low",
    ]);
    expect(addRes.code).toBe(0);

    const tomlPath = path.join(t.root, "projects", projectId, ".project_config.toml");
    const readEntry = async () => {
      const parsed = parseToml(await fs.readFile(tomlPath, "utf8")) as {
        models: Array<{ provider: string; model_id: string; thinking_levels?: string[] }>;
      };
      return parsed.models.find((m) => m.provider === "custom" && m.model_id === "cli-model")!;
    };
    expect((await readEntry()).thinking_levels).toEqual(["none", "low", "xhigh"]);

    // Empty string sets explicit non-reasoning `[]`.
    const emptyRes = await runConfigModel([
      "add",
      "--root",
      t.root,
      "--project-id",
      projectId,
      "--provider",
      "custom",
      "--model-id",
      "cli-model",
      "--thinking-levels",
      "",
    ]);
    expect(emptyRes.code).toBe(0);
    expect((await readEntry()).thinking_levels).toEqual([]);

    // `--clear-thinking-levels` removes the field.
    const clearRes = await runConfigModel([
      "add",
      "--root",
      t.root,
      "--project-id",
      projectId,
      "--provider",
      "custom",
      "--model-id",
      "cli-model",
      "--clear-thinking-levels",
    ]);
    expect(clearRes.code).toBe(0);
    expect("thinking_levels" in (await readEntry())).toBe(false);

    // Rejects conflicting flags and group-level invocations without `--model-id`.
    const conflict = await runConfigModel([
      "add",
      "--root",
      t.root,
      "--project-id",
      projectId,
      "--provider",
      "custom",
      "--model-id",
      "cli-model",
      "--thinking-levels",
      "low",
      "--clear-thinking-levels",
    ]);
    expect(conflict.code).not.toBe(0);

    const groupOnly = await runConfigModel([
      "add",
      "--root",
      t.root,
      "--project-id",
      projectId,
      "--provider",
      "custom",
      "--base-url",
      "https://example.invalid/v1",
      "--thinking-levels",
      "low",
    ]);
    expect(groupOnly.code).not.toBe(0);
  });

  it("clears model.thinking_level from system_config.yaml when Agent config sends thinkingLevel: null", async () => {
    const cfgUrl = `/api/projects/${projectId}/agents/default_agent/config`;
    const yamlPath = path.join(
      t.root,
      "projects",
      projectId,
      "agents",
      "default_agent",
      "agent_state",
      "system_config.yaml",
    );

    const setRes = await owner.put(cfgUrl, {
      config: { model: { thinkingLevel: "none", maxTokens: 24000 } },
    });
    expect(setRes.status).toBe(200);
    const afterSet = parseYaml(await fs.readFile(yamlPath, "utf8")) as {
      model?: { thinking_level?: string; max_tokens?: number };
    };
    expect(afterSet.model).toMatchObject({ thinking_level: "none", max_tokens: 24000 });

    // Omitting `thinkingLevel` preserves the stored `"none"`.
    const partialRes = await owner.put(cfgUrl, {
      config: { model: { maxTokens: 16000 } },
    });
    expect(partialRes.status).toBe(200);
    const afterPartial = parseYaml(await fs.readFile(yamlPath, "utf8")) as {
      model?: { thinking_level?: string; max_tokens?: number };
    };
    expect(afterPartial.model).toMatchObject({ thinking_level: "none", max_tokens: 16000 });

    // Sending `thinkingLevel: null` deletes `thinking_level` from `system_config.yaml`.
    const clearRes = await owner.put(cfgUrl, {
      config: { model: { thinkingLevel: null } },
    });
    expect(clearRes.status).toBe(200);
    const afterClear = parseYaml(await fs.readFile(yamlPath, "utf8")) as {
      model?: { thinking_level?: string; max_tokens?: number };
    };
    expect(afterClear.model).toMatchObject({ max_tokens: 16000 });
    expect("thinking_level" in (afterClear.model ?? {})).toBe(false);
  });

  it("validates explicit thinkingLevel on Session create & PATCH (400 invalid_thinking_level), clears on null, and clamps on never-ran switch-model", async () => {
    const putModels = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "toggle-wide",
          baseUrl: "https://example.invalid/v1",
          apiKey: "sk-1",
          clientType: "openai-responses",
          thinkingLevels: ["none", "low", "medium", "high", "xhigh"],
        },
        {
          provider: "custom",
          modelId: "mandatory-capped",
          baseUrl: "https://example.invalid/v1",
          apiKey: "sk-2",
          clientType: "openai-responses",
          thinkingLevels: ["low", "medium", "high"],
        },
        {
          provider: "custom",
          modelId: "non-reasoning",
          baseUrl: "https://example.invalid/v1",
          apiKey: "sk-3",
          clientType: "openai-chat",
          thinkingLevels: [],
        },
      ],
    });
    expect(putModels.status).toBe(200);
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models/default`, {
          provider: "custom",
          modelId: "mandatory-capped",
        })
      ).status,
    ).toBe(200);

    const sessionsUrl = `/api/projects/${projectId}/agents/default_agent/sessions`;

    // Rejects `"none"` and `"xhigh"` on mandatory-capped (`["low", "medium", "high"]`) before creating a Session.
    const badNone = await owner.post(sessionsUrl, { thinkingLevel: "none" });
    expect(badNone.status).toBe(400);
    expect(((await badNone.json()) as ErrorBody).error.code).toBe("invalid_thinking_level");

    const badXhigh = await owner.post(sessionsUrl, { thinkingLevel: "xhigh" });
    expect(badXhigh.status).toBe(400);
    expect(((await badXhigh.json()) as ErrorBody).error.code).toBe("invalid_thinking_level");

    // Rejects any thinkingLevel on `non-reasoning` (`[]`).
    const badPlain = await owner.post(sessionsUrl, {
      provider: "custom",
      modelId: "non-reasoning",
      thinkingLevel: "low",
    });
    expect(badPlain.status).toBe(400);
    expect(((await badPlain.json()) as ErrorBody).error.code).toBe("invalid_thinking_level");

    // Accepts `"none"` on `toggle-wide`, PATCHes to `"xhigh"`, rejects `"max"`, and clamps on never-ran switch-model.
    const createdRes = await owner.post(sessionsUrl, {
      provider: "custom",
      modelId: "toggle-wide",
      thinkingLevel: "none",
    });
    expect(createdRes.status).toBe(201);
    const sessionId = ((await createdRes.json()) as SessionCreateResponse).session.sessionId;

    // Switching from `toggle-wide` (`"none"`) to `mandatory-capped` clears the incompatible `"none"` pin.
    const switchFromNone = await owner.post(`/api/sessions/${sessionId}/switch-model`, {
      provider: "custom",
      modelId: "mandatory-capped",
    });
    expect(switchFromNone.status).toBe(200);
    const afterNoneSwitch = (await (
      await owner.get(`/api/sessions/${sessionId}`)
    ).json()) as SessionResponse;
    expect(afterNoneSwitch.session.thinkingLevel).toBeUndefined();

    // Switch back to `toggle-wide`, pin `"xhigh"`, reject `"max"` with 400, then switch to `mandatory-capped` -> clamps to `"high"`.
    expect(
      (
        await owner.post(`/api/sessions/${sessionId}/switch-model`, {
          provider: "custom",
          modelId: "toggle-wide",
        })
      ).status,
    ).toBe(200);

    const patchBad = await owner.patch(`/api/sessions/${sessionId}`, { thinkingLevel: "max" });
    expect(patchBad.status).toBe(400);
    expect(((await patchBad.json()) as ErrorBody).error.code).toBe("invalid_thinking_level");

    const patchXhigh = await owner.patch(`/api/sessions/${sessionId}`, { thinkingLevel: "xhigh" });
    expect(patchXhigh.status).toBe(200);
    expect(((await patchXhigh.json()) as SessionResponse).session.thinkingLevel).toBe("xhigh");

    const switchFromXhigh = await owner.post(`/api/sessions/${sessionId}/switch-model`, {
      provider: "custom",
      modelId: "mandatory-capped",
    });
    expect(switchFromXhigh.status).toBe(200);
    const afterXhighSwitch = (await (
      await owner.get(`/api/sessions/${sessionId}`)
    ).json()) as SessionResponse;
    expect(afterXhighSwitch.session.thinkingLevel).toBe("high");

    // `PATCH { thinkingLevel: null }` clears the pin back to unpinned inheritance.
    const patchClear = await owner.patch(`/api/sessions/${sessionId}`, { thinkingLevel: null });
    expect(patchClear.status).toBe(200);
    const afterClearGet = (await (
      await owner.get(`/api/sessions/${sessionId}`)
    ).json()) as SessionResponse;
    expect(afterClearGet.session.thinkingLevel).toBeUndefined();
  });

  // Given: a catalog preset (`openai/gpt-6-luna`) whose declared `thinkingLevels` differs from the official protocol baseline, plus a synced remote row carrying a stale override
  // When:  re-adding `openai/gpt-6-luna` without `thinkingLevels`, or planning machine model sync after clearing a local override
  // Then:  both `PUT /models` and `penguin config model add` restore the preset's `["none", "low", "medium", "high", "xhigh"]`, and `planModelSync` sends `thinkingLevels: null` to clear the remote override
  it("restores catalog thinkingLevels when re-adding a preset and propagates cleared overrides in planModelSync", async () => {
    const putPreset = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "openai",
          modelId: "gpt-6-luna",
          apiKey: "sk-openai-0123456789",
        },
      ],
    });
    expect(putPreset.status).toBe(200);
    const lunaFromPut = ((await putPreset.json()) as ModelsResponse).models[0]!;
    expect(lunaFromPut.thinkingLevels).toEqual(["none", "low", "medium", "high", "xhigh", "max"]);
    expect(lunaFromPut.supportsThinkingOff).toBe(true);

    // Remove and re-add via CLI without `--thinking-levels` -> restores the catalog preset's `thinking_levels`.
    await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        {
          provider: "custom",
          modelId: "placeholder",
          baseUrl: "https://example.invalid/v1",
          clientType: "openai-chat",
        },
      ],
    });
    const cliAdd = await runConfigModel([
      "add",
      "--root",
      t.root,
      "--project-id",
      projectId,
      "--provider",
      "openai",
      "--model-id",
      "gpt-6-luna",
      "--api-key",
      "sk-openai-0123456789",
    ]);
    expect(cliAdd.code).toBe(0);
    const afterCli = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    const lunaFromCli = afterCli.models.find(
      (m) => m.provider === "openai" && m.modelId === "gpt-6-luna",
    )!;
    expect(lunaFromCli.thinkingLevels).toEqual(["none", "low", "medium", "high", "xhigh", "max"]);

    // Clearing a local `thinking_levels` override sends `thinkingLevels: null` when the remote row still carries `configuredThinkingLevels`.
    const syncPlan = planModelSync(
      {
        models: [
          {
            provider: "custom",
            model_id: "hybrid-model",
            client_type: "openai-responses",
            base_url: "https://example.invalid/v1",
            api_key: "sk-local-0123456789",
          },
        ],
      },
      {
        models: [
          {
            provider: "custom",
            modelId: "hybrid-model",
            isDefault: false,
            clientType: "openai-responses",
            thinkingLevels: [],
            configuredThinkingLevels: [],
            supportsThinkingOff: false,
            credential: { baseUrl: "https://example.invalid/v1" },
            effective: {
              baseUrlSource: "model",
              clientTypeSource: "model",
              apiKeySource: "none",
            },
          },
        ],
        providers: {},
      },
    );
    expect(syncPlan.models[0]?.thinkingLevels).toBeNull();
  });
});
