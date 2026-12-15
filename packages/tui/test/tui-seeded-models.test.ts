/**
 * First-run seeded catalog behavior for untouched bundled `vllm` presets vs explicitly configured
 * and custom keyless models.
 *
 * Scenarios:
 * - Given a freshly seeded Project with no credentials and no default model (full built-in catalog
 *   including untouched keyless `vllm` presets on the catalog loopback endpoint), `readyChatModels`
 *   and `hasReadyChatModel` exclude every untouched `vllm` preset while shared `modelReadiness`
 *   still reports them ready; `/model` picker focuses only `Add or connect model`, `/model` and
 *   `/switch-model` completions offer no presets, and `/login` completions still include `vllm`.
 * - Given a freshly seeded Project started in `runTui`, the welcome banner and footer guide the
 *   user to `/login` (never `/model to choose` or `No default model`), `Ctrl+L` opens an empty
 *   model picker focused on `Add or connect model`, `Ctrl+P` reports no ready models instead of
 *   cycling untouched `vllm` presets, and zero writes are sent.
 * - Given an untouched bundled `vllm` preset that is explicitly the Project default or the current
 *   Session model, only that preset is treated as ready across pickers, scoped models, model
 *   choices, and banner readiness while sibling untouched `vllm` presets stay excluded.
 * - Given explicitly configured or custom keyless models (custom `vllm` model ID, overridden
 *   `vllm` group or row `baseUrl`, cleared group `baseUrl`, `vllm` key from group/row/env,
 *   overridden `clientType`, or keyless `custom`/user-defined open-server groups), each is kept as
 *   ready while trailing-slash equivalents of the catalog default endpoint stay excluded.
 * - Given a freshly seeded Project in `runTui`, `/login` still offers `vLLM`, an explicit
 *   `/model vllm/<preset>` routes through targeted `/login` setup to activate it, and when one
 *   keyed model exists beside untouched `vllm` presets, `Ctrl+P` sees only that single keyed model.
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { effectiveConnection } from "@prismshadow/penguin-core";
import type {
  ModelInfo,
  ModelsResponse,
  ProviderConnectionDto,
} from "@prismshadow/penguin-server/api";
import { getMessages } from "@prismshadow/penguin-server/cli";
import {
  catalogEntryFor,
  modelEnvPreviewKey,
  presetModelEntries,
  presetProviderTable,
} from "@prismshadow/penguin-server/model-catalog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrapInteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { buildSessionBanner, hasReadyChatModel } from "../src/chrome.js";
import { buildTuiSlashCommands } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import type { ModelSetupRunner } from "../src/model-actions.js";
import { collectProviderCandidates } from "../src/model-setup-api.js";
import { buildModelChoices, buildModelPickerOptions } from "../src/pickers.js";
import {
  buildScopedModelsPickerOptions,
  createScopedModelsStore,
  isReadyChatModel,
  readyChatModels,
} from "../src/scoped-models.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const copyEn = getTuiCopy("en");
const tEn = getMessages("en");
const CTRL_L = "\x0c";
const CTRL_P = "\x10";
const ESC = "\x1b";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 100, rows = 28) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.onInput = onInput;
  }

  stop(): void {
    this.started = false;
    this.onInput = undefined;
  }

  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.writes.push(data);
  }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }

  plainOutput(): string {
    return stripTerminalSequences(this.writes.join(""));
  }

  outputSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
  }

  mark(): number {
    return this.writes.length;
  }
}

/** Builds a fresh Project `ModelsResponse` matching `ProjectConfigService.getModels` on a new Project. */
function buildFreshSeededModelsResponse(): ModelsResponse {
  const providerTable = presetProviderTable();
  const providers: Record<string, ProviderConnectionDto> = Object.fromEntries(
    Object.entries(providerTable).map(([id, conn]) => [
      id,
      {
        ...(conn.base_url !== undefined ? { baseUrl: conn.base_url } : {}),
        ...(conn.client_type !== undefined ? { clientType: conn.client_type } : {}),
      },
    ]),
  );
  const models: ModelInfo[] = presetModelEntries(providerTable).map((entry) => {
    const group = providers[entry.provider];
    const own = {
      provider: entry.provider,
      modelId: entry.model_id,
      ...(entry.client_type !== undefined ? { clientType: entry.client_type } : {}),
      ...(entry.base_url !== undefined ? { baseUrl: entry.base_url } : {}),
    };
    const eff = effectiveConnection(own, group);
    const cat = catalogEntryFor(entry.provider, entry.model_id);
    const envKey = modelEnvPreviewKey(own, group);
    return {
      provider: entry.provider,
      modelId: entry.model_id,
      ...(cat?.displayName !== undefined ? { displayName: cat.displayName } : {}),
      ...(cat?.tool === true ? { chatEligible: false } : {}),
      ...(entry.client_type !== undefined ? { clientType: entry.client_type } : {}),
      ...(envKey !== undefined ? { envKey } : {}),
      ...(entry.base_url !== undefined ? { credential: { baseUrl: entry.base_url } } : {}),
      effective: {
        ...(eff.baseUrl !== undefined ? { baseUrl: eff.baseUrl } : {}),
        baseUrlSource: eff.baseUrlSource,
        ...(eff.clientType !== undefined ? { clientType: eff.clientType } : {}),
        clientTypeSource: eff.clientTypeSource,
        apiKeySource: "none",
      },
      isDefault: false,
    };
  });
  return { providers, models };
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
) {
  const term = new FakeTerminal();
  const done = runTui({ approvalMode: "allow-all", verbose: false, ...opts }, tEn, {
    terminal: term,
    out: { write: () => true },
    color: false,
    spinnerIntervalMs: 0,
    processHooks: false,
    ...runtime,
  });
  return { term, done };
}

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

describe("seeded vllm presets vs ready chat models", () => {
  it("excludes untouched bundled vllm presets from ready pickers and completions while keeping shared modelReadiness unchanged", async () => {
    const seeded = buildFreshSeededModelsResponse();
    const vllmPresets = seeded.models.filter((m) => m.provider === "vllm");
    expect(vllmPresets.length).toBeGreaterThan(0);

    // Shared modelReadiness continues to report keyless vLLM rows as ready.
    for (const row of vllmPresets) {
      expect(modelReadiness(seeded, { provider: row.provider, modelId: row.modelId })).toEqual({
        kind: "ready",
      });
      expect(isReadyChatModel(seeded, row)).toBe(false);
    }

    expect(readyChatModels(seeded)).toEqual([]);
    expect(hasReadyChatModel(seeded)).toBe(false);

    // /model picker has only Add or connect model and omits Ctrl+S default hint.
    const picker = buildModelPickerOptions(seeded, undefined, copyEn);
    expect(picker.items.map((item) => item.value.kind)).toEqual(["add"]);
    expect(picker.initialSelectedId).toBe("__add_model__");
    expect(picker.saveHint).toBeUndefined();

    // Slash completions hide untouched presets for /model & /switch-model, but retain them for /login.
    const choices = buildModelChoices(seeded, undefined, copyEn);
    expect(choices.filter((c) => c.available)).toEqual([]);
    const commands = buildTuiSlashCommands({ copy: copyEn, getModels: () => choices });
    const modelCmd = commands.find((c) => c.name === "model")!;
    const switchCmd = commands.find((c) => c.name === "switch-model")!;
    const loginCmd = commands.find((c) => c.name === "login")!;
    expect(await modelCmd.getArgumentCompletions?.("vllm")).toBeNull();
    expect(await switchCmd.getArgumentCompletions?.("vllm")).toBeNull();
    const loginMatches = await loginCmd.getArgumentCompletions?.("vllm");
    expect(loginMatches?.some((item) => item.value.startsWith("vllm/"))).toBe(true);
  });

  it("guides a fresh seeded Project to /login on startup, shows empty Ctrl+L picker, and refuses Ctrl+P cycling", async () => {
    const seeded = buildFreshSeededModelsResponse();
    server.defaultModel = null;
    server.projectProviders = seeded.providers as unknown as Record<
      string,
      Record<string, unknown>
    >;
    server.projectModels = seeded.models as unknown as Array<Record<string, unknown>>;

    const tui = launchTui();
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain("Run /login to connect a provider"),
    );

    const startup = tui.term.plainOutput();
    expect(startup).toContain("Run /login to connect a provider");
    expect(startup).toContain("/login to connect");
    expect(startup).not.toContain("No default model");
    expect(startup).not.toContain("/model to choose");

    // Ctrl+L opens /model focused on Add or connect model with zero vLLM preset rows.
    const pickerMark = tui.term.mark();
    tui.term.send(CTRL_L);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(pickerMark)).toContain("Add or connect model"),
    );
    expect(tui.term.outputSince(pickerMark)).not.toContain("Qwen/Qwen");
    expect(tui.term.outputSince(pickerMark)).not.toContain("DeepSeek-V4");
    tui.term.send(ESC);

    // Ctrl+P reports no ready models instead of cycling through untouched vLLM presets.
    const cycleMark = tui.term.mark();
    tui.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(cycleMark)).toContain(copyEn.notices.noReadyModels),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("includes an untouched bundled vllm preset only when explicitly Project default or active current model", async () => {
    const seeded = buildFreshSeededModelsResponse();
    const vllmPresets = seeded.models.filter((m) => m.provider === "vllm");
    const chosen = vllmPresets[0]!;
    const target = { provider: chosen.provider, modelId: chosen.modelId };

    // 1. Project default via defaultModel: only that preset becomes ready.
    const withDefault: ModelsResponse = {
      ...seeded,
      defaultModel: target,
      models: seeded.models.map((m) =>
        m.provider === target.provider && m.modelId === target.modelId
          ? { ...m, isDefault: true }
          : m,
      ),
    };
    expect(readyChatModels(withDefault).map((m) => m.modelId)).toEqual([target.modelId]);
    expect(hasReadyChatModel(withDefault)).toBe(true);

    // 2. Project default via row.isDefault alone (minimal fixture without defaultModel).
    const withRowDefault: ModelsResponse = {
      ...seeded,
      models: seeded.models.map((m) =>
        m.provider === target.provider && m.modelId === target.modelId
          ? { ...m, isDefault: true }
          : m,
      ),
    };
    expect(readyChatModels(withRowDefault).map((m) => m.modelId)).toEqual([target.modelId]);

    // 3. Explicit active current model (not Project default): only current preset is ready.
    expect(readyChatModels(seeded, target).map((m) => m.modelId)).toEqual([target.modelId]);
    expect(hasReadyChatModel(seeded, target)).toBe(true);
    const picker = buildModelPickerOptions(seeded, target, copyEn);
    const switchTargets = picker.items
      .filter((item) => item.value.kind === "switch")
      .map((item) => (item.value.kind === "switch" ? item.value.target : null));
    expect(switchTargets).toEqual([target]);

    const scoped = buildScopedModelsPickerOptions({
      models: seeded,
      projectId: "default_project",
      current: target,
      store: createScopedModelsStore(),
      copy: copyEn,
    });
    const scopedTargets = scoped.items
      .filter((item) => item.value.kind === "toggle")
      .map((item) => (item.value.kind === "toggle" ? item.value.target : null));
    expect(scopedTargets).toEqual([target]);

    const choices = buildModelChoices(seeded, target, copyEn);
    expect(choices.filter((c) => c.available).map((c) => c.modelId)).toEqual([target.modelId]);

    // Banner readiness agrees when the pending session explicitly targets the preset.
    server.defaultModel = null;
    server.projectProviders = seeded.providers as unknown as Record<
      string,
      Record<string, unknown>
    >;
    server.projectModels = seeded.models as unknown as Array<Record<string, unknown>>;
    const boot = await bootstrapInteractiveSession(
      {
        approvalMode: "allow-all",
        verbose: false,
        provider: target.provider,
        modelId: target.modelId,
      },
      tEn,
    );
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;
    const session = new InteractiveSession(boot.bootstrap, tEn, {
      renderer: () => ({ handle() {} }),
    });
    const banner = buildSessionBanner({
      session,
      cachedModels: seeded,
      version: "0.2.22",
      remote: false,
      t: tEn,
    });
    expect(banner.setup).toBe("ready");
    expect(banner.hasReadyModels).toBe(true);
  });

  it("keeps explicitly configured and custom keyless models ready while excluding trailing-slash catalog defaults", () => {
    const base = buildFreshSeededModelsResponse();
    const vllmPresets = base.models.filter((m) => m.provider === "vllm");
    const firstPreset = vllmPresets[0]!;

    // Trailing slash on catalog default endpoint is still untouched.
    const trailingSlash: ModelsResponse = {
      ...base,
      providers: {
        ...base.providers,
        vllm: { ...base.providers.vllm, baseUrl: "http://127.0.0.1:8000/v1/" },
      },
    };
    expect(readyChatModels(trailingSlash)).toEqual([]);

    // Custom (non-catalog) keyless model under vllm stays ready; catalog presets stay excluded.
    const customVllmRow: ModelInfo = {
      provider: "vllm",
      modelId: "my-org/custom-vllm",
      effective: {
        baseUrl: "http://127.0.0.1:8000/v1",
        baseUrlSource: "provider",
        clientType: "openai-chat-vllm-adapter",
        clientTypeSource: "provider",
        apiKeySource: "none",
      },
      isDefault: false,
    };
    const withCustomVllm: ModelsResponse = { ...base, models: [...base.models, customVllmRow] };
    expect(readyChatModels(withCustomVllm).map((m) => m.modelId)).toEqual(["my-org/custom-vllm"]);

    // Overridden vllm group baseUrl makes vllm presets ready.
    const overriddenGroupUrl: ModelsResponse = {
      ...base,
      providers: {
        ...base.providers,
        vllm: { ...base.providers.vllm, baseUrl: "http://10.0.0.5:8000/v1" },
      },
    };
    expect(readyChatModels(overriddenGroupUrl).length).toBe(vllmPresets.length);

    // Cleared group baseUrl (e.g. relying on VLLM_BASE_URL) is not treated as untouched default.
    const clearedGroupUrl: ModelsResponse = {
      ...base,
      providers: {
        ...base.providers,
        vllm: { clientType: "openai-chat-vllm-adapter" },
      },
      models: base.models.map((m) =>
        m.provider === "vllm"
          ? {
              ...m,
              effective: {
                baseUrlSource: "none",
                clientType: "openai-chat-vllm-adapter",
                clientTypeSource: "provider",
                apiKeySource: "none",
              },
            }
          : m,
      ),
    };
    expect(readyChatModels(clearedGroupUrl).length).toBe(vllmPresets.length);

    // Row-level baseUrl override makes only that row ready.
    const rowOverride: ModelsResponse = {
      ...base,
      models: base.models.map((m) =>
        m === firstPreset
          ? {
              ...m,
              credential: { baseUrl: "http://127.0.0.1:8001/v1" },
              effective: {
                ...m.effective,
                baseUrl: "http://127.0.0.1:8001/v1",
                baseUrlSource: "model",
              },
            }
          : m,
      ),
    };
    expect(readyChatModels(rowOverride).map((m) => m.modelId)).toEqual([firstPreset.modelId]);

    // Credential from group key, row key, or env var makes vllm presets ready.
    const withGroupKey: ModelsResponse = {
      ...base,
      providers: {
        ...base.providers,
        vllm: { ...base.providers.vllm, apiKeyMasked: "sk-…1234" },
      },
      models: base.models.map((m) =>
        m.provider === "vllm"
          ? {
              ...m,
              effective: { ...m.effective, apiKeySource: "provider", apiKeyMasked: "sk-…1234" },
            }
          : m,
      ),
    };
    expect(readyChatModels(withGroupKey).length).toBe(vllmPresets.length);

    const withRowKey: ModelsResponse = {
      ...base,
      models: base.models.map((m) =>
        m === firstPreset
          ? {
              ...m,
              credential: { apiKeyMasked: "sk-…row" },
              effective: { ...m.effective, apiKeySource: "model", apiKeyMasked: "sk-…row" },
            }
          : m,
      ),
    };
    expect(readyChatModels(withRowKey).map((m) => m.modelId)).toEqual([firstPreset.modelId]);

    const withEnvKey: ModelsResponse = {
      ...base,
      models: base.models.map((m) =>
        m === firstPreset
          ? {
              ...m,
              envKey: "VLLM_API_KEY",
              envKeyMasked: "sk-…env",
              effective: { ...m.effective, apiKeySource: "env", apiKeyMasked: "sk-…env" },
            }
          : m,
      ),
    };
    expect(readyChatModels(withEnvKey).map((m) => m.modelId)).toEqual([firstPreset.modelId]);

    // Overridden vllm group protocol (open MMSP) and custom keyless open-server rows stay ready.
    const withMmspOverride: ModelsResponse = {
      ...base,
      providers: {
        ...base.providers,
        vllm: { ...base.providers.vllm, clientType: "mmsp" },
      },
      models: base.models.map((m) =>
        m.provider === "vllm" ? { ...m, effective: { ...m.effective, clientType: "mmsp" } } : m,
      ),
    };
    expect(readyChatModels(withMmspOverride).length).toBe(vllmPresets.length);

    const customOpenServerRow: ModelInfo = {
      provider: "my-local",
      modelId: "open-mmsp-model",
      clientType: "mmsp",
      credential: { baseUrl: "http://127.0.0.1:9000/v1" },
      effective: {
        baseUrl: "http://127.0.0.1:9000/v1",
        baseUrlSource: "model",
        clientType: "mmsp",
        clientTypeSource: "model",
        apiKeySource: "none",
      },
      isDefault: false,
    };
    const withOpenServer: ModelsResponse = {
      ...base,
      models: [...base.models, customOpenServerRow],
    };
    expect(readyChatModels(withOpenServer).map((m) => `${m.provider}/${m.modelId}`)).toEqual([
      "my-local/open-mmsp-model",
    ]);
  });

  it("retains /login vllm and explicit /model vllm/<preset> access, and keeps Ctrl+P scoped to real keyed models", async () => {
    const seeded = buildFreshSeededModelsResponse();
    const firstVllm = seeded.models.find((m) => m.provider === "vllm")!;

    // /login provider catalog still surfaces vLLM for explicit connection.
    const providerIds = collectProviderCandidates(seeded).map((p) => p.id);
    expect(providerIds).toContain("vllm");

    // Explicit /model vllm/<preset> routes into targeted /login setup and activates cleanly.
    server.defaultModel = null;
    server.projectProviders = seeded.providers as unknown as Record<
      string,
      Record<string, unknown>
    >;
    server.projectModels = seeded.models as unknown as Array<Record<string, unknown>>;

    const setupCalls: Array<{ mode: string; target?: { provider: string; modelId: string } }> = [];
    const modelSetup: ModelSetupRunner = async (opts) => {
      setupCalls.push({ mode: opts.mode, ...(opts.target ? { target: opts.target } : {}) });
      return opts.target ?? null;
    };

    const tui = launchTui({}, { modelSetup });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const activateMark = tui.term.mark();
    tui.term.pasteAndSubmit(`/model vllm/${firstVllm.modelId}`);
    await vi.waitFor(() =>
      expect(tui.term.outputSince(activateMark)).toContain(
        tEn.switchModelHeld(`${firstVllm.modelId} (vllm)`),
      ),
    );
    expect(setupCalls).toEqual([
      { mode: "login", target: { provider: "vllm", modelId: firstVllm.modelId } },
    ]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // With one keyed model beside untouched vLLM presets, Ctrl+P sees only that single keyed model.
    const keyedRow = seeded.models.find((m) => m.provider === "openai")!;
    const withOneKeyed: ModelsResponse = {
      ...seeded,
      defaultModel: { provider: keyedRow.provider, modelId: keyedRow.modelId },
      providers: {
        ...seeded.providers,
        openai: { ...seeded.providers.openai, apiKeyMasked: "sk-…live" },
      },
      models: seeded.models.map((m) =>
        m.provider === keyedRow.provider && m.modelId === keyedRow.modelId
          ? {
              ...m,
              isDefault: true,
              effective: { ...m.effective, apiKeySource: "provider", apiKeyMasked: "sk-…live" },
            }
          : m,
      ),
    };
    server.defaultModel = { provider: keyedRow.provider, modelId: keyedRow.modelId };
    server.projectProviders = withOneKeyed.providers as unknown as Record<
      string,
      Record<string, unknown>
    >;
    server.projectModels = withOneKeyed.models as unknown as Array<Record<string, unknown>>;

    const tui2 = launchTui();
    await vi.waitFor(() => expect(tui2.term.started).toBe(true));

    const cycleMark = tui2.term.mark();
    tui2.term.send(CTRL_P);
    await vi.waitFor(() =>
      expect(tui2.term.outputSince(cycleMark)).toContain(
        copyEn.notices.onlyOneReadyModel(`${keyedRow.modelId} (${keyedRow.provider})`),
      ),
    );

    tui2.term.pasteAndSubmit("/exit");
    await tui2.done;
  });
});
