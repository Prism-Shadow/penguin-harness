/**
 * Offline behavioral tests for the TUI interactive model setup wizard (`runModelSetup`:
 * `/login`, `/logout`, `/default`) against the real `/api/projects/:p/models*` HTTP contract.
 *
 * Scenarios:
 * - Given a Project with built-in models and no key, `/login` shows server origin, scope, and
 *   endpoint before secret input, saves via narrow `PUT /models/providers/:provider`, optionally
 *   sets the Project default via narrow `PUT /models/default`, returns the chosen model, makes
 *   no external/probe calls, and never leaks the raw secret to screen output, notices, or history.
 * - Given `/login` with a `target` whose own endpoint differs from its group (`custom/Atria-Dawn`
 *   while `providers.custom` points elsewhere), credentials are scoped to that model only, reload
 *   and merge onto fresh server state (preserving concurrent additions, `displayName: ""`,
 *   `fastMode`, `maxTokens`, `pricing`, `vision`, other rows' credentials, masks, default, vision,
 *   and tool bindings), and never touch `providers.custom`.
 * - Given `/login` choosing Custom OpenAI-compatible endpoint, invalid URLs, built-in provider
 *   names, conflicting user-group origins, and invalid model IDs are rejected inline; saving to a
 *   new group isolates credentials to that group, while saving to `custom` isolates credentials to
 *   the model row without affecting other `custom` rows.
 * - Given `/login` choosing keyless Local Ollama, non-loopback URLs are rejected, no secret prompt
 *   is shown, saving stores `openai-chat` with the local `"ollama"` placeholder so `modelReadiness`
 *   is ready, and a second Ollama port isolates onto the model row instead of redirecting existing
 *   `ollama` models.
 * - Given `/login` inside an addable provider (`openrouter` with an existing group key, or keyless
 *   `vllm`), entering a custom model ID preserves existing keys or saves keyless; missing catalog
 *   presets can be re-added, while an unaddable target in a vendor-only group is refused without
 *   writing.
 * - Given `/login` on an already-ready model, keeping the existing credential skips redundant
 *   writes while still offering Project default; choosing replace updates only the target scope,
 *   and a failing post-save default-model write warns safely without failing the completed login.
 * - Given `/logout`, confirmation defaults to cancel; cancelling writes nothing; confirming clears
 *   ONLY the selected provider key (narrow `PUT /models/providers/:provider`) or ONLY the selected
 *   model key (reloaded `PUT /models`), handles targeted logout (disambiguating when both model
 *   and group keys reach the target) and concurrent disappearance safely, and reports when only
 *   server env keys exist.
 * - Given `/default`, only chat-eligible ready models are offered (hiding tool and unkeyed models),
 *   confirming writes narrow `PUT /models/default`, selecting the current default skips writing,
 *   targeted `/default` accepts usable models and warns on unavailable ones, and empty states emit
 *   a warning without writing.
 * - Given an active tool approval, stale `isCurrent()`, cancellation at any step, or concurrent
 *   endpoint drift on a user-defined group, no write request is sent and `runModelSetup` returns
 *   `null`.
 * - Given server errors (401, 403, 500 echoing raw, URI-encoded, and JSON-escaped secrets) or
 *   network failures, `runModelSetup` never throws, suppresses echoed server details after secret
 *   entry behind a fixed localized HTTP error notice with zero leaked secret variants, and returns
 *   `null`; running with `locale: "zh"` renders Chinese copy throughout.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalClientType, effectiveConnection } from "@prismshadow/penguin-core";
import type {
  ModelInfo,
  ModelRefDto,
  ModelsResponse,
  ModelsUpdateRequest,
  ModelUpdateEntry,
  ProviderConnectionDto,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import { getMessages, ServerClient, type Connection } from "@prismshadow/penguin-server/cli";
import {
  catalogEntryFor,
  fixedClientTypeRefuses,
  modelEnvPreviewKey,
  providerInfo,
  unaddableModel,
  unroutableVendorModel,
} from "@prismshadow/penguin-server/model-catalog";
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import { runModelSetup, type RunModelSetupOptions } from "../src/model-setup.js";
import type {
  NoticeTranscriptItem,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  ScreenLocale,
  TranscriptItem,
} from "../src/screen/types.js";

// ---------------------------------------------------------------------------
// Edge fake 1: Stateful HTTP server implementing the real models routes contract
// ---------------------------------------------------------------------------

interface StoredProviderRow {
  baseUrl?: string;
  clientType?: string;
  apiKey?: string;
  createdAt?: string;
}

interface StoredModelRow {
  provider: string;
  modelId: string;
  displayName?: string;
  contextWindow?: number;
  clientType?: string;
  vision?: boolean;
  maxTokens?: number;
  fastMode?: boolean;
  pricing?: { cacheRead: number; cacheWrite: number; output: number };
  apiKey?: string;
  baseUrl?: string;
  createdAt?: string;
  chatEligible?: boolean;
  envKey?: string;
  envKeyMasked?: string;
}

interface RecordedRequest {
  method: string;
  path: string;
  body?: unknown;
}

const USER_GROUP_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

function maskKey(key: string): string {
  if (key.length <= 8) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

class FakeModelsServer {
  readonly requests: RecordedRequest[] = [];
  readonly providers = new Map<string, StoredProviderRow>();
  models: StoredModelRow[] = [];
  defaultModel?: ModelRefDto;
  visionModel?: ModelRefDto;
  toolModels: Record<string, ModelRefDto> = {};
  nextError?: { method?: string; path?: string; status: number; code: string; message: string };
  throwNetworkOn?: { method?: string; path?: string };
  onRequest?: (method: string, path: string, count: number) => void;

  private readonly origin: string;

  constructor(origin = "http://127.0.0.1:7368") {
    this.origin = origin;
  }

  install(): void {
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const urlStr =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const u = new URL(urlStr);
      if (u.origin !== this.origin) {
        throw new Error(`Unexpected external request to ${urlStr}`);
      }
      const method = (init?.method ?? "GET").toUpperCase();
      const apiPath = u.pathname;
      const body =
        typeof init?.body === "string" && init.body.length > 0 ? JSON.parse(init.body) : undefined;
      this.requests.push({ method, path: apiPath, ...(body !== undefined ? { body } : {}) });
      this.onRequest?.(method, apiPath, this.requests.length);

      if (
        this.throwNetworkOn &&
        (!this.throwNetworkOn.method || this.throwNetworkOn.method === method) &&
        (!this.throwNetworkOn.path || this.throwNetworkOn.path === apiPath)
      ) {
        throw new TypeError("fetch failed");
      }

      if (
        this.nextError &&
        (!this.nextError.method || this.nextError.method === method) &&
        (!this.nextError.path || this.nextError.path === apiPath)
      ) {
        const err = this.nextError;
        this.nextError = undefined;
        return this.json({ error: { code: err.code, message: err.message } }, err.status);
      }

      return this.handle(method, apiPath, body);
    });
  }

  private json(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  private bad(code: string, message: string, status = 400): Response {
    return this.json({ error: { code, message } }, status);
  }

  snapshot(): ModelsResponse {
    const providersDto: Record<string, ProviderConnectionDto> = {};
    for (const [id, p] of this.providers.entries()) {
      providersDto[id] = {
        ...(p.baseUrl !== undefined ? { baseUrl: p.baseUrl } : {}),
        ...(p.clientType !== undefined ? { clientType: p.clientType } : {}),
        ...(p.apiKey !== undefined ? { apiKeyMasked: maskKey(p.apiKey) } : {}),
        ...(p.createdAt !== undefined ? { createdAt: p.createdAt } : {}),
      };
    }

    const modelsDto: ModelInfo[] = this.models.map((m) => {
      const group = this.providers.get(m.provider);
      const groupShape =
        group === undefined
          ? undefined
          : { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKey };
      const own = {
        provider: m.provider,
        modelId: m.modelId,
        clientType: canonicalClientType(m.clientType),
        baseUrl: m.baseUrl,
        apiKey: m.apiKey,
      };
      const eff = effectiveConnection(own, groupShape);
      const envKey = m.envKey ?? modelEnvPreviewKey(own, groupShape);
      const envKeyMasked = m.envKeyMasked;
      const cat = catalogEntryFor(m.provider, m.modelId);
      const displayName = m.displayName === "" ? "" : (m.displayName ?? cat?.displayName);
      return {
        provider: m.provider,
        modelId: m.modelId,
        ...(displayName !== undefined ? { displayName } : {}),
        ...(m.chatEligible === false || cat?.tool === true ? { chatEligible: false } : {}),
        isDefault:
          this.defaultModel !== undefined &&
          this.defaultModel.provider === m.provider &&
          this.defaultModel.modelId === m.modelId,
        ...(m.contextWindow !== undefined ? { contextWindow: m.contextWindow } : {}),
        ...(own.clientType ? { clientType: own.clientType } : {}),
        ...(m.vision !== undefined ? { vision: m.vision } : {}),
        ...(m.maxTokens !== undefined ? { maxTokens: m.maxTokens } : {}),
        ...(m.fastMode === true ? { fastMode: true } : {}),
        ...(m.pricing !== undefined ? { pricing: { ...m.pricing } } : {}),
        ...(envKey ? { envKey } : {}),
        ...(envKeyMasked ? { envKeyMasked } : {}),
        ...(m.apiKey !== undefined || m.baseUrl !== undefined
          ? {
              credential: {
                ...(m.apiKey !== undefined ? { apiKeyMasked: maskKey(m.apiKey) } : {}),
                ...(m.baseUrl !== undefined ? { baseUrl: m.baseUrl } : {}),
                ...(m.createdAt !== undefined ? { createdAt: m.createdAt } : {}),
              },
            }
          : {}),
        effective: {
          ...(eff.baseUrl !== undefined ? { baseUrl: eff.baseUrl } : {}),
          baseUrlSource: eff.baseUrlSource,
          ...(eff.clientType !== undefined ? { clientType: eff.clientType } : {}),
          clientTypeSource: eff.clientTypeSource,
          apiKeySource:
            eff.apiKeySource !== "none"
              ? eff.apiKeySource
              : envKeyMasked !== undefined
                ? "env"
                : "none",
          ...(eff.apiKey !== undefined
            ? { apiKeyMasked: maskKey(eff.apiKey) }
            : envKeyMasked !== undefined
              ? { apiKeyMasked: envKeyMasked }
              : {}),
        },
      };
    });

    return {
      ...(this.defaultModel !== undefined ? { defaultModel: { ...this.defaultModel } } : {}),
      ...(this.visionModel !== undefined ? { visionModel: { ...this.visionModel } } : {}),
      ...(Object.keys(this.toolModels).length > 0 ? { toolModels: { ...this.toolModels } } : {}),
      providers: providersDto,
      models: modelsDto,
    };
  }

  private applyProviderPatch(provider: string, patch: ProviderConnectionUpdate): Response | null {
    if (providerInfo(provider) === undefined && !USER_GROUP_NAME_RE.test(provider)) {
      return this.bad("invalid_provider", `invalid provider ${provider}`);
    }
    const existing = this.providers.get(provider);
    if (
      patch.clientType !== undefined &&
      fixedClientTypeRefuses(provider, "group", patch.clientType, existing?.clientType)
    ) {
      return this.bad("penguin_go_protocol_fixed", "protocol is fixed");
    }
    if (patch.baseUrl !== undefined && patch.baseUrl !== null && !isHttpUrl(patch.baseUrl)) {
      return this.bad("bad_request", "baseUrl must be http(s)");
    }
    const next: StoredProviderRow = { ...(existing ?? {}) };
    if (patch.baseUrl === null) delete next.baseUrl;
    else if (patch.baseUrl !== undefined) next.baseUrl = patch.baseUrl.trim();
    if (patch.clientType === null) delete next.clientType;
    else if (patch.clientType !== undefined) next.clientType = patch.clientType.trim();
    if (patch.clearApiKey) {
      delete next.apiKey;
      delete next.createdAt;
    }
    if (patch.apiKey !== undefined) {
      if (patch.apiKey.trim().length === 0) {
        return this.bad("bad_request", "apiKey must be non-empty");
      }
      next.apiKey = patch.apiKey;
      next.createdAt = "2026-12-14T00:00:00.000Z";
    }
    if (next.baseUrl === undefined && next.clientType === undefined && next.apiKey === undefined) {
      this.providers.delete(provider);
    } else {
      this.providers.set(provider, next);
    }
    return null;
  }

  private handle(method: string, apiPath: string, body: unknown): Response {
    // Reject any unprompted external-calling endpoints if ever invoked.
    if (/\/models\/(test|detect|list|detect-vision|balance|sync-presets)$/.test(apiPath)) {
      return this.bad("forbidden_probe", `Unexpected endpoint called: ${method} ${apiPath}`, 500);
    }

    const baseMatch = /^\/api\/projects\/([^/]+)\/models$/.exec(apiPath);
    if (baseMatch && method === "GET") {
      return this.json(this.snapshot());
    }
    if (baseMatch && method === "PUT") {
      const req = body as ModelsUpdateRequest;
      if (!Array.isArray(req?.models)) return this.bad("bad_request", "models must be an array");

      // Mirror project-config-service.ts validation rules.
      if (req.providers) {
        for (const [provider, patch] of Object.entries(req.providers)) {
          const err = this.applyProviderPatch(provider, patch);
          if (err !== null) return err;
        }
      }

      const prevByKey = new Map(this.models.map((m) => [`${m.provider}\0${m.modelId}`, m]));
      const seen = new Set<string>();
      const nextModels: StoredModelRow[] = [];

      for (const entry of req.models as ModelUpdateEntry[]) {
        const key = `${entry.provider}\0${entry.modelId}`;
        if (seen.has(key)) return this.bad("bad_request", `duplicate model ${key}`);
        seen.add(key);

        const prev = prevByKey.get(key);
        const group = this.providers.get(entry.provider);
        const effClient = effectiveConnection(
          {
            provider: entry.provider,
            modelId: entry.modelId,
            clientType: canonicalClientType(entry.clientType),
          },
          group
            ? { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKey }
            : undefined,
        ).clientType;

        if (prev === undefined && unroutableVendorModel(entry.provider, entry.modelId, effClient)) {
          return this.bad("model_not_routable", `unroutable ${entry.provider}/${entry.modelId}`);
        }
        if (prev === undefined && unaddableModel(entry.provider, entry.modelId)) {
          return this.bad("model_not_addable", `unaddable ${entry.provider}/${entry.modelId}`);
        }

        const next: StoredModelRow = {
          provider: entry.provider,
          modelId: entry.modelId,
          ...(prev?.apiKey !== undefined ? { apiKey: prev.apiKey } : {}),
          ...(prev?.baseUrl !== undefined ? { baseUrl: prev.baseUrl } : {}),
          ...(prev?.createdAt !== undefined ? { createdAt: prev.createdAt } : {}),
          ...(prev?.chatEligible !== undefined ? { chatEligible: prev.chatEligible } : {}),
          ...(prev?.envKey !== undefined ? { envKey: prev.envKey } : {}),
          ...(prev?.envKeyMasked !== undefined ? { envKeyMasked: prev.envKeyMasked } : {}),
        };
        if (entry.displayName !== undefined) next.displayName = entry.displayName;
        if (entry.contextWindow !== undefined) next.contextWindow = entry.contextWindow;
        if (entry.clientType) next.clientType = canonicalClientType(entry.clientType);
        if (entry.vision !== undefined) next.vision = entry.vision;
        if (entry.maxTokens !== undefined) next.maxTokens = entry.maxTokens;
        if (entry.fastMode === true) next.fastMode = true;
        if (entry.pricing !== undefined) next.pricing = { ...entry.pricing };
        if (entry.clearApiKey) {
          delete next.apiKey;
          delete next.createdAt;
        }
        if (entry.apiKey !== undefined) {
          next.apiKey = entry.apiKey;
          next.createdAt = "2026-12-14T00:00:00.000Z";
        }
        if (entry.baseUrl === null) delete next.baseUrl;
        else if (entry.baseUrl !== undefined) next.baseUrl = entry.baseUrl;
        nextModels.push(next);
      }

      this.models = nextModels;
      if (req.defaultModel !== undefined) {
        if (!seen.has(`${req.defaultModel.provider}\0${req.defaultModel.modelId}`)) {
          return this.bad("bad_request", "defaultModel not in models");
        }
        this.defaultModel = req.defaultModel;
      }
      if (req.visionModel === null) {
        this.visionModel = undefined;
      } else if (req.visionModel !== undefined) {
        this.visionModel = req.visionModel;
      }
      if (req.toolModels !== undefined) {
        this.toolModels = { ...req.toolModels };
      }
      return this.json(this.snapshot());
    }

    const providerMatch = /^\/api\/projects\/([^/]+)\/models\/providers\/([^/]+)$/.exec(apiPath);
    if (providerMatch && method === "PUT") {
      const provider = decodeURIComponent(providerMatch[2]!);
      const err = this.applyProviderPatch(provider, (body ?? {}) as ProviderConnectionUpdate);
      if (err !== null) return err;
      return this.json(this.snapshot());
    }

    const defaultMatch = /^\/api\/projects\/([^/]+)\/models\/default$/.exec(apiPath);
    if (defaultMatch && method === "PUT") {
      const ref = body as ModelRefDto;
      const exists = this.models.some(
        (m) => m.provider === ref?.provider && m.modelId === ref?.modelId,
      );
      if (!exists) return this.bad("bad_request", "defaultModel must be included in models");
      this.defaultModel = { provider: ref.provider, modelId: ref.modelId };
      return this.json({ defaultModel: this.defaultModel });
    }

    return this.bad("not_found", `Unhandled route ${method} ${apiPath}`, 404);
  }
}

// ---------------------------------------------------------------------------
// Edge fake 2: Scripted PenguinTuiScreen capturing every UI call and text surface
// ---------------------------------------------------------------------------

interface PromptInputCall {
  readonly title: string;
  readonly subtitle?: string;
  readonly placeholder?: string;
  readonly initialValue?: string;
  readonly secret?: boolean;
  readonly allowEmpty?: boolean;
}

type ScriptStep =
  | {
      readonly kind: "pick";
      readonly select: (options: PickerOptions<unknown>) => string | null;
    }
  | {
      readonly kind: "prompt";
      readonly answer: (options: PromptInputCall) => string | null;
    };

class ScriptedScreen {
  readonly pickerCalls: PickerOptions<unknown>[] = [];
  readonly promptCalls: PromptInputCall[] = [];
  readonly notices: NoticeTranscriptItem[] = [];
  readonly historyCalls: string[] = [];
  readonly draftCalls: string[] = [];
  activeApproval = false;

  private readonly steps: ScriptStep[];
  private cursor = 0;

  constructor(steps: readonly ScriptStep[]) {
    this.steps = [...steps];
  }

  asScreen(): PenguinTuiScreen {
    const self = this;
    const screen = {
      hasActiveApproval: () => self.activeApproval,
      upsertItem: (item: TranscriptItem) => {
        if (item.kind === "notice") self.notices.push(item);
      },
      addHistory: (text: string) => {
        self.historyCalls.push(text);
      },
      setDraft: (text: string) => {
        self.draftCalls.push(text);
      },
      openPicker: async <T>(options: PickerOptions<T>): Promise<PickerItem<T> | null> => {
        self.pickerCalls.push(options as PickerOptions<unknown>);
        const step = self.steps[self.cursor++];
        if (!step)
          throw new Error(`Unexpected openPicker("${options.title}") with no scripted step`);
        if (step.kind !== "pick") {
          throw new Error(`Expected ${step.kind}, got openPicker("${options.title}")`);
        }
        const chosenId = step.select(options as PickerOptions<unknown>);
        if (chosenId === null) return null;
        const found = options.items.find((item) => item.id === chosenId);
        if (!found) {
          throw new Error(
            `Scripted picker id "${chosenId}" not found in [${options.items.map((i) => i.id).join(", ")}]`,
          );
        }
        return found;
      },
      promptInput: async (options: PromptInputCall): Promise<string | null> => {
        self.promptCalls.push(options);
        const step = self.steps[self.cursor++];
        if (!step)
          throw new Error(`Unexpected promptInput("${options.title}") with no scripted step`);
        if (step.kind !== "prompt") {
          throw new Error(`Expected ${step.kind}, got promptInput("${options.title}")`);
        }
        return step.answer(options);
      },
    };
    return screen as unknown as PenguinTuiScreen;
  }

  /** Concatenates every user-visible string rendered to pickers, prompts, notices, drafts, history. */
  allVisibleText(): string {
    const parts: string[] = [];
    for (const p of this.pickerCalls) {
      parts.push(p.title, p.subtitle ?? "", p.placeholder ?? "", p.emptyMessage ?? "");
      for (const item of p.items) {
        parts.push(item.label, item.description ?? "", item.detail ?? "", item.badge ?? "");
      }
    }
    for (const p of this.promptCalls) {
      parts.push(p.title, p.subtitle ?? "", p.placeholder ?? "", p.initialValue ?? "");
    }
    for (const n of this.notices) parts.push(n.text);
    parts.push(...this.historyCalls, ...this.draftCalls);
    return parts.join("\n");
  }

  assertAllStepsConsumed(): void {
    expect(this.cursor).toBe(this.steps.length);
  }
}

const pickById = (id: string | null): ScriptStep => ({
  kind: "pick",
  select: () => id,
});

const promptWith = (value: string | null): ScriptStep => ({
  kind: "prompt",
  answer: () => value,
});

function makeClient(baseUrl = "http://127.0.0.1:7368", loopback = true): ServerClient {
  const conn: Connection = {
    baseUrl,
    root: "/tmp/unused-test-root",
    loopback,
    autoStarted: false,
    fromRoot: false,
  };
  return new ServerClient(conn, getMessages("en"));
}

function seedStandardProject(server: FakeModelsServer): void {
  server.providers.set("openrouter", {
    baseUrl: "https://openrouter.ai/api/v1",
    clientType: "openai-responses",
  });
  server.providers.set("vllm", {
    baseUrl: "http://127.0.0.1:8000/v1",
    clientType: "openai-chat-vllm-adapter",
  });
  server.models = [
    {
      provider: "openai",
      modelId: "gpt-6-astra",
      displayName: "GPT-6 Astra",
      contextWindow: 400000,
    },
    {
      provider: "deepseek",
      modelId: "deepseek-v4",
      displayName: "DeepSeek V4",
      contextWindow: 128000,
    },
    {
      provider: "openrouter",
      modelId: "openai/gpt-6-astra",
      displayName: "GPT-6 Astra",
      contextWindow: 400000,
    },
    {
      provider: "vllm",
      modelId: "Qwen/Qwen3.8-27B",
      displayName: "Qwen 3.8 27B",
      contextWindow: 262144,
    },
    {
      provider: "custom",
      modelId: "Atria-Dawn",
      displayName: "Atria Dawn",
      contextWindow: 262144,
      clientType: "ant-messages",
      baseUrl: "https://api.atria-asi.ai",
      vision: false,
    },
    {
      provider: "google",
      modelId: "gemini-3.1-flash-image",
      displayName: "Gemini 3.1 Flash Image",
      chatEligible: false,
    },
  ];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Behavioral scenarios
// ---------------------------------------------------------------------------

describe("runModelSetup /login built-in providers", () => {
  it("shows server origin, scope, and endpoint before secret, saves via narrow provider PUT, offers default, and leaks no raw key", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.install();

    const secret = "sk-live-secret-998877665544";
    const screen = new ScriptedScreen([
      pickById("provider:openai"),
      pickById("row:gpt-6-astra"),
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.secret).toBe(true);
          expect(opts.initialValue).toBeUndefined();
          expect(opts.subtitle).toContain("http://127.0.0.1:7368");
          expect(opts.subtitle).toContain("default_project");
          expect(opts.subtitle).toContain("OpenAI");
          expect(opts.subtitle).toContain("https://api.openai.com/v1");
          return secret;
        },
      },
      {
        kind: "pick",
        select: (opts) => {
          expect(opts.subtitle).toContain("http://127.0.0.1:7368");
          expect(opts.subtitle).toContain("https://api.openai.com/v1");
          const confirmItem = opts.items.find((i) => i.id === "confirm");
          expect(confirmItem?.detail).not.toContain(secret);
          return "confirm";
        },
      },
      pickById("set"),
    ]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(result).toEqual({ provider: "openai", modelId: "gpt-6-astra" });
    screen.assertAllStepsConsumed();
    expect(server.providers.get("openai")?.apiKey).toBe(secret);
    expect(server.defaultModel).toEqual({ provider: "openai", modelId: "gpt-6-astra" });

    // Narrow endpoints only: initial GET -> fresh GET revalidation -> narrow provider PUT -> default PUT.
    expect(server.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /api/projects/default_project/models",
      "GET /api/projects/default_project/models",
      "PUT /api/projects/default_project/models/providers/openai",
      "PUT /api/projects/default_project/models/default",
    ]);

    // Zero raw key leakage anywhere on screen, notices, draft, or history.
    expect(screen.allVisibleText()).not.toContain(secret);
    expect(screen.historyCalls).toEqual([]);
    expect(screen.draftCalls).toEqual([]);
  });

  it("handles targeted missing-key login on a model with its own endpoint via model-scoped reload+merge without leaking keys to the provider group or overwriting concurrent changes", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("custom", {
      baseUrl: "http://127.0.0.1:8080/v1",
      clientType: "openai-chat",
      apiKey: "sk-other-host-key-1111",
    });
    server.models.push({
      provider: "custom",
      modelId: "my-local",
      displayName: "",
      contextWindow: 65536,
      maxTokens: 4096,
      fastMode: true,
      vision: true,
      pricing: { cacheRead: 0.1, cacheWrite: 0.2, output: 0.3 },
      apiKey: "sk-row-keep-2222",
      baseUrl: "http://127.0.0.1:9000/v1",
    });
    server.defaultModel = { provider: "custom", modelId: "my-local" };
    server.visionModel = { provider: "custom", modelId: "my-local" };
    server.toolModels = { image: { provider: "google", modelId: "gemini-3.1-flash-image" } };

    // Simulate a concurrent addition on the server between initial GET and reload before PUT.
    server.onRequest = (method, path, count) => {
      if (method === "GET" && path === "/api/projects/p1/models" && count === 1) {
        server.models.push({
          provider: "deepseek",
          modelId: "deepseek-concurrent",
          apiKey: "sk-concurrent-3333",
        });
      }
    };
    server.install();

    const atriaSecret = "sk-atria-only-secret-7777";
    const screen = new ScriptedScreen([
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.secret).toBe(true);
          expect(opts.subtitle).toContain("https://api.atria-asi.ai");
          expect(opts.subtitle).toContain("custom/Atria-Dawn");
          return atriaSecret;
        },
      },
      pickById("confirm"),
      pickById("keep"),
    ]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "p1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "custom", modelId: "Atria-Dawn" },
    });

    expect(result).toEqual({ provider: "custom", modelId: "Atria-Dawn" });
    screen.assertAllStepsConsumed();

    // Host isolation: providers.custom kept its original key untouched; Atria got its own key.
    expect(server.providers.get("custom")?.apiKey).toBe("sk-other-host-key-1111");
    expect(server.models.find((m) => m.modelId === "Atria-Dawn")?.apiKey).toBe(atriaSecret);

    // Unrelated rows, masks, concurrent additions, and metadata were preserved verbatim.
    const kept = server.models.find((m) => m.modelId === "my-local")!;
    expect(kept.apiKey).toBe("sk-row-keep-2222");
    expect(kept.baseUrl).toBe("http://127.0.0.1:9000/v1");
    expect(kept.displayName).toBe("");
    expect(kept.maxTokens).toBe(4096);
    expect(kept.fastMode).toBe(true);
    expect(kept.pricing).toEqual({ cacheRead: 0.1, cacheWrite: 0.2, output: 0.3 });
    expect(server.models.find((m) => m.modelId === "deepseek-concurrent")?.apiKey).toBe(
      "sk-concurrent-3333",
    );
    expect(server.defaultModel).toEqual({ provider: "custom", modelId: "my-local" });
    expect(server.visionModel).toEqual({ provider: "custom", modelId: "my-local" });
    expect(server.toolModels).toEqual({
      image: { provider: "google", modelId: "gemini-3.1-flash-image" },
    });

    // Verify PUT body never echoed masked keys back as plaintext apiKey.
    const putReq = server.requests.find(
      (r) => r.method === "PUT" && r.path === "/api/projects/p1/models",
    );
    expect(putReq).toBeDefined();
    const putBody = putReq!.body as ModelsUpdateRequest;
    expect(putBody.providers).toBeUndefined();
    expect(putBody.models.find((m) => m.modelId === "my-local")?.apiKey).toBeUndefined();
    expect(putBody.models.find((m) => m.modelId === "deepseek-concurrent")?.apiKey).toBeUndefined();
    expect(screen.allVisibleText()).not.toContain(atriaSecret);
  });

  it("refuses adding an unaddable target model to a built-in vendor-only group without writing", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.install();

    const screen = new ScriptedScreen([]);
    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "openai", modelId: "not-in-catalog" },
    });

    expect(result).toBeNull();
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
    expect(screen.notices.some((n) => n.tone === "warning" && n.text.includes("Custom"))).toBe(
      true,
    );
  });
});

describe("runModelSetup /login custom endpoints, Ollama, and custom model IDs", () => {
  it("guides adding a custom OpenAI-compatible endpoint with validation, host-conflict rejection, remote origin disclosure, and secret redaction", async () => {
    const server = new FakeModelsServer("https://penguin.example.com");
    seedStandardProject(server);
    server.providers.set("lan-box", {
      baseUrl: "http://10.0.0.5:8000/v1",
      clientType: "openai-chat",
      apiKey: "sk-lan-secret",
    });
    server.install();

    const customSecret = "sk-together-secret-4242";
    const screen = new ScriptedScreen([
      pickById("__custom_endpoint__"),
      promptWith("ftp://invalid"),
      promptWith("https://api.together.xyz/v1"),
      promptWith("openai"), // built-in rejected
      promptWith("lan-box"), // conflicting host rejected
      promptWith("together"),
      pickById("openai-responses"),
      promptWith("   "), // blank rejected
      promptWith("bad\u0007id"), // control chars rejected
      promptWith("meta-llama/Llama-4"),
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.secret).toBe(true);
          expect(opts.subtitle).toContain("https://penguin.example.com (remote)");
          expect(opts.subtitle).toContain("together");
          expect(opts.subtitle).toContain("https://api.together.xyz/v1");
          return customSecret;
        },
      },
      pickById("confirm"),
      pickById("set"),
    ]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient("https://penguin.example.com", false),
      projectId: "proj-remote",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(result).toEqual({ provider: "together", modelId: "meta-llama/Llama-4" });
    screen.assertAllStepsConsumed();
    expect(server.providers.get("together")).toMatchObject({
      baseUrl: "https://api.together.xyz/v1",
      clientType: "openai-responses",
      apiKey: customSecret,
    });
    expect(server.providers.get("lan-box")?.baseUrl).toBe("http://10.0.0.5:8000/v1");
    expect(server.defaultModel).toEqual({ provider: "together", modelId: "meta-llama/Llama-4" });
    expect(modelReadiness(server.snapshot(), result!).kind).toBe("ready");
    expect(screen.allVisibleText()).not.toContain(customSecret);
  });

  it("isolates custom endpoints placed in the `custom` group onto the model row so Atria-Dawn is never affected", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.install();

    const secret = "sk-custom-row-only-5555";
    const screen = new ScriptedScreen([
      pickById("__custom_endpoint__"),
      promptWith("https://proxy.internal/v1"),
      promptWith("custom"),
      pickById("openai-chat"),
      promptWith("my-proxy-model"),
      promptWith(secret),
      pickById("confirm"),
      pickById("keep"),
    ]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(result).toEqual({ provider: "custom", modelId: "my-proxy-model" });
    expect(server.providers.get("custom")).toBeUndefined();
    const added = server.models.find(
      (m) => m.provider === "custom" && m.modelId === "my-proxy-model",
    );
    expect(added).toMatchObject({
      baseUrl: "https://proxy.internal/v1",
      clientType: "openai-chat",
      apiKey: secret,
    });
    expect(server.models.find((m) => m.modelId === "Atria-Dawn")?.apiKey).toBeUndefined();
    expect(screen.allVisibleText()).not.toContain(secret);
  });

  it("connects keyless local Ollama on loopback without a secret prompt, rejects non-loopback URLs, and isolates conflicting Ollama ports", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.install();

    const screen1 = new ScriptedScreen([
      pickById("__ollama__"),
      promptWith("https://remote-ollama.example.com/v1"), // non-loopback refused
      promptWith("http://127.0.0.1:11434/v1"),
      promptWith("qwen3.5:0.8b"),
      pickById("confirm"),
      pickById("set"),
    ]);

    const first = await runModelSetup({
      screen: screen1.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(first).toEqual({ provider: "ollama", modelId: "qwen3.5:0.8b" });
    expect(screen1.promptCalls.every((p) => p.secret !== true)).toBe(true);
    expect(server.providers.get("ollama")).toMatchObject({
      baseUrl: "http://127.0.0.1:11434/v1",
      clientType: "openai-chat",
      apiKey: "ollama",
    });
    expect(modelReadiness(server.snapshot(), first!).kind).toBe("ready");

    // A second Ollama endpoint on a different loopback port isolates onto the model row.
    const screen2 = new ScriptedScreen([
      pickById("__ollama__"),
      promptWith("http://127.0.0.1:11435/v1"),
      promptWith("llama3.2"),
      pickById("confirm"),
      pickById("keep"),
    ]);

    const second = await runModelSetup({
      screen: screen2.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(second).toEqual({ provider: "ollama", modelId: "llama3.2" });
    expect(server.providers.get("ollama")?.baseUrl).toBe("http://127.0.0.1:11434/v1");
    expect(server.models.find((m) => m.modelId === "llama3.2")).toMatchObject({
      baseUrl: "http://127.0.0.1:11435/v1",
      clientType: "openai-chat",
      apiKey: "ollama",
    });
  });

  it("allows entering a custom model ID inside an already-keyed addable provider and inside keyless vLLM", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openrouter", {
      baseUrl: "https://openrouter.ai/api/v1",
      clientType: "openai-responses",
      apiKey: "sk-or-existing-1234",
    });
    server.install();

    const orScreen = new ScriptedScreen([
      pickById("provider:openrouter"),
      pickById("__custom_model__"),
      promptWith("qwen/qwen3-coder"),
      pickById("keep"),
      pickById("confirm"),
      pickById("keep"),
    ]);

    const orResult = await runModelSetup({
      screen: orScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(orResult).toEqual({ provider: "openrouter", modelId: "qwen/qwen3-coder" });
    expect(server.providers.get("openrouter")?.apiKey).toBe("sk-or-existing-1234");
    expect(modelReadiness(server.snapshot(), orResult!).kind).toBe("ready");

    // Keyless vLLM custom model saves with zero apiKey and is immediately ready.
    const vllmScreen = new ScriptedScreen([
      pickById("provider:vllm"),
      pickById("__custom_model__"),
      promptWith("my-org/custom-vllm"),
      pickById("keyless"),
      pickById("confirm"),
      pickById("keep"),
    ]);

    const vllmResult = await runModelSetup({
      screen: vllmScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(vllmResult).toEqual({ provider: "vllm", modelId: "my-org/custom-vllm" });
    expect(server.providers.get("vllm")?.apiKey).toBeUndefined();
    expect(server.models.find((m) => m.modelId === "my-org/custom-vllm")?.apiKey).toBeUndefined();
    expect(modelReadiness(server.snapshot(), vllmResult!).kind).toBe("ready");
  });

  it("keeps an already-ready model without unnecessary writes when user chooses Keep, and supports replacing the key even if setting default later fails", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openai", { apiKey: "sk-existing-9999" });
    server.defaultModel = { provider: "openai", modelId: "gpt-6-astra" };
    server.install();

    const screen = new ScriptedScreen([pickById("keep")]);
    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "openai", modelId: "gpt-6-astra" },
    });

    expect(result).toEqual({ provider: "openai", modelId: "gpt-6-astra" });
    expect(server.requests.map((r) => r.method)).toEqual(["GET"]);

    // Now replace key on a non-default ready model and fail the optional default PUT.
    server.defaultModel = undefined;
    server.nextError = {
      method: "PUT",
      path: "/api/projects/default_project/models/default",
      status: 500,
      code: "internal_error",
      message: "default write failed",
    };
    const rotatedSecret = "sk-rotated-openai-8888";
    const replaceScreen = new ScriptedScreen([
      pickById("replace"),
      promptWith("   "), // blank rejected inline
      promptWith(rotatedSecret),
      pickById("confirm"),
      pickById("set"),
    ]);
    const replaced = await runModelSetup({
      screen: replaceScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "openai", modelId: "gpt-6-astra" },
    });

    expect(replaced).toEqual({ provider: "openai", modelId: "gpt-6-astra" });
    expect(server.providers.get("openai")?.apiKey).toBe(rotatedSecret);
    expect(replaceScreen.notices.some((n) => n.tone === "success")).toBe(true);
    expect(replaceScreen.notices.some((n) => n.tone === "warning")).toBe(true);
    expect(replaceScreen.allVisibleText()).not.toContain(rotatedSecret);
  });

  it("handles adding a custom model via the Custom provider entry and deduplicates an existing model ID entered in OpenRouter", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openrouter", {
      baseUrl: "https://openrouter.ai/api/v1",
      clientType: "openai-responses",
      apiKey: "sk-or-keep",
    });
    server.install();

    const customSecret = "sk-via-custom-provider-777";
    const customScreen = new ScriptedScreen([
      pickById("provider:custom"),
      pickById("__custom_model__"),
      promptWith("https://my-custom-host.example/v1"),
      pickById("ant-messages"),
      promptWith("claude-custom"),
      promptWith(customSecret),
      pickById("confirm"),
      pickById("keep"),
    ]);
    const customRes = await runModelSetup({
      screen: customScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });
    expect(customRes).toEqual({ provider: "custom", modelId: "claude-custom" });
    expect(server.providers.get("custom")).toBeUndefined();
    expect(server.models.find((m) => m.modelId === "claude-custom")?.apiKey).toBe(customSecret);
    expect(customScreen.allVisibleText()).not.toContain(customSecret);

    // Typing an already-existing model ID in OpenRouter routes to configuring that existing row.
    const dupScreen = new ScriptedScreen([
      pickById("provider:openrouter"),
      pickById("__custom_model__"),
      promptWith("openai/gpt-6-astra"),
      pickById("keep"),
      pickById("keep"),
    ]);
    const dupRes = await runModelSetup({
      screen: dupScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });
    expect(dupRes).toEqual({ provider: "openrouter", modelId: "openai/gpt-6-astra" });
    expect(
      server.models.filter(
        (m) => m.provider === "openrouter" && m.modelId === "openai/gpt-6-astra",
      ),
    ).toHaveLength(1);
  });
});

describe("runModelSetup /logout", () => {
  it("defaults confirmation to cancel, clears ONLY the selected provider key via narrow PUT, and preserves baseUrl, other providers, and model keys", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openrouter", {
      baseUrl: "https://openrouter.ai/api/v1",
      clientType: "openai-responses",
      apiKey: "sk-or-clear-me",
    });
    server.providers.set("openai", { apiKey: "sk-openai-keep-me" });
    server.models.find((m) => m.modelId === "Atria-Dawn")!.apiKey = "sk-atria-keep-me";
    server.install();

    // First attempt: user cancels confirmation -> zero writes.
    const cancelScreen = new ScriptedScreen([
      pickById("provider:openrouter"),
      {
        kind: "pick",
        select: (opts) => {
          expect(opts.initialSelectedId).toBe("cancel");
          return "cancel";
        },
      },
    ]);
    const cancelled = await runModelSetup({
      screen: cancelScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
    });
    expect(cancelled).toBeNull();
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);

    // Second attempt: user explicitly confirms -> narrow provider PUT clears only openrouter's key.
    const confirmScreen = new ScriptedScreen([
      pickById("provider:openrouter"),
      pickById("confirm"),
    ]);
    const cleared = await runModelSetup({
      screen: confirmScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
    });

    expect(cleared).toBeNull();
    expect(server.providers.get("openrouter")).toMatchObject({
      baseUrl: "https://openrouter.ai/api/v1",
      clientType: "openai-responses",
    });
    expect(server.providers.get("openrouter")?.apiKey).toBeUndefined();
    expect(server.providers.get("openai")?.apiKey).toBe("sk-openai-keep-me");
    expect(server.models.find((m) => m.modelId === "Atria-Dawn")?.apiKey).toBe("sk-atria-keep-me");
    const writes = server.requests.filter((r) => r.method !== "GET");
    expect(writes).toEqual([
      {
        method: "PUT",
        path: "/api/projects/default_project/models/providers/openrouter",
        body: { clearApiKey: true },
      },
    ]);
  });

  it("clears ONLY a selected model-specific key via reload+merge PUT while preserving other rows and provider keys", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openai", { apiKey: "sk-openai-keep" });
    server.models.find((m) => m.modelId === "Atria-Dawn")!.apiKey = "sk-atria-clear";
    server.install();

    const screen = new ScriptedScreen([pickById("model:custom\0Atria-Dawn"), pickById("confirm")]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
    });

    expect(result).toBeNull();
    expect(server.models.find((m) => m.modelId === "Atria-Dawn")?.apiKey).toBeUndefined();
    expect(server.providers.get("openai")?.apiKey).toBe("sk-openai-keep");
  });

  it("handles targeted logout (including disambiguating model vs group key) and skips writing when a model disappeared concurrently", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openai", { apiKey: "sk-openai-group" });
    server.models.find((m) => m.modelId === "gpt-6-astra")!.apiKey = "sk-openai-row";
    server.install();

    // Both group key and model key reach openai/gpt-6-astra -> asks user which ONE to clear.
    const disambigScreen = new ScriptedScreen([
      {
        kind: "pick",
        select: (opts) => {
          expect(opts.items.map((i) => i.id)).toEqual([
            "provider:openai",
            "model:openai\0gpt-6-astra",
          ]);
          return "model:openai\0gpt-6-astra";
        },
      },
      pickById("confirm"),
    ]);
    await runModelSetup({
      screen: disambigScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
      target: { provider: "openai", modelId: "gpt-6-astra" },
    });
    expect(server.models.find((m) => m.modelId === "gpt-6-astra")?.apiKey).toBeUndefined();
    expect(server.providers.get("openai")?.apiKey).toBe("sk-openai-group");

    // Concurrent disappearance of Atria-Dawn before reload -> zero PUT written.
    server.models.find((m) => m.modelId === "Atria-Dawn")!.apiKey = "sk-atria-temp";
    server.onRequest = (method, path, count) => {
      if (
        method === "GET" &&
        path === "/api/projects/default_project/models" &&
        count === server.requests.length
      ) {
        if (server.requests.filter((r) => r.method === "GET").length === 4) {
          server.models = server.models.filter((m) => m.modelId !== "Atria-Dawn");
        }
      }
    };
    const goneScreen = new ScriptedScreen([pickById("confirm")]);
    const writesBefore = server.requests.filter((r) => r.method !== "GET").length;
    const goneRes = await runModelSetup({
      screen: goneScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
      target: { provider: "custom", modelId: "Atria-Dawn" },
    });
    expect(goneRes).toBeNull();
    expect(server.requests.filter((r) => r.method !== "GET").length).toBe(writesBefore);
    expect(goneScreen.notices.some((n) => n.text.includes("no longer exists"))).toBe(true);
  });

  it("reports clearly and skips writing when no saved credentials exist (including env-only models)", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.models.find((m) => m.modelId === "gpt-6-astra")!.envKey = "OPENAI_API_KEY";
    server.models.find((m) => m.modelId === "gpt-6-astra")!.envKeyMasked = "sk-e...nv01";
    server.install();

    const screen = new ScriptedScreen([]);
    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
    });

    expect(result).toBeNull();
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
    expect(screen.notices[0]?.text).toContain("environment");
  });
});

describe("runModelSetup /default", () => {
  it("offers only chat-eligible ready models, confirms, and updates via narrow PUT /models/default", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.providers.set("openai", { apiKey: "sk-openai-ready" });
    server.providers.set("google", { apiKey: "sk-google-tool-only" });
    server.defaultModel = { provider: "vllm", modelId: "Qwen/Qwen3.8-27B" };
    server.install();

    const screen = new ScriptedScreen([
      {
        kind: "pick",
        select: (opts) => {
          const ids = opts.items.map((i) => i.id);
          // Ready chat models included; unkeyed deepseek & tool-only google image excluded.
          expect(ids).toContain("openai\0gpt-6-astra");
          expect(ids).toContain("vllm\0Qwen/Qwen3.8-27B");
          expect(ids).not.toContain("deepseek\0deepseek-v4");
          expect(ids).not.toContain("google\0gemini-3.1-flash-image");
          return "openai\0gpt-6-astra";
        },
      },
      pickById("confirm"),
    ]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
    });

    expect(result).toEqual({ provider: "openai", modelId: "gpt-6-astra" });
    expect(server.defaultModel).toEqual({ provider: "openai", modelId: "gpt-6-astra" });
    expect(server.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /api/projects/default_project/models",
      "PUT /api/projects/default_project/models/default",
    ]);
  });

  it("skips writing when selecting the model that is already Project default, and warns when no models are ready", async () => {
    const server = new FakeModelsServer();
    server.models = [{ provider: "openai", modelId: "gpt-6-astra" }];
    server.install();

    const emptyScreen = new ScriptedScreen([]);
    expect(
      await runModelSetup({
        screen: emptyScreen.asScreen(),
        client: makeClient(),
        projectId: "default_project",
        locale: "en",
        isCurrent: () => true,
        mode: "default",
      }),
    ).toBeNull();
    expect(emptyScreen.notices[0]?.tone).toBe("warning");
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);

    // Now configure key & default and re-select same default.
    server.providers.set("openai", { apiKey: "sk-ready" });
    server.defaultModel = { provider: "openai", modelId: "gpt-6-astra" };
    const sameScreen = new ScriptedScreen([pickById("openai\0gpt-6-astra")]);
    const sameRes = await runModelSetup({
      screen: sameScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
    });
    expect(sameRes).toEqual({ provider: "openai", modelId: "gpt-6-astra" });
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);

    // Targeted /default on an unavailable model warns and skips writing.
    server.models.push({ provider: "deepseek", modelId: "deepseek-v4" });
    const unreadyTargetScreen = new ScriptedScreen([]);
    const unreadyRes = await runModelSetup({
      screen: unreadyTargetScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
      target: { provider: "deepseek", modelId: "deepseek-v4" },
    });
    expect(unreadyRes).toBeNull();
    expect(unreadyTargetScreen.notices[0]?.tone).toBe("warning");
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });
});

describe("runModelSetup safety guards, error ownership, secret redaction, and zh locale", () => {
  it("blocks when an approval is active at entry and aborts without writing if session turns stale mid-wizard", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.install();

    const blockedScreen = new ScriptedScreen([]);
    blockedScreen.activeApproval = true;
    const blocked = await runModelSetup({
      screen: blockedScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });
    expect(blocked).toBeNull();
    expect(server.requests).toEqual([]);
    expect(blockedScreen.notices[0]?.tone).toBe("warning");

    // Stale `isCurrent()` flips false while confirmation overlay is resolving -> zero writes!
    let current = true;
    const staleScreen = new ScriptedScreen([
      promptWith("sk-stale-secret-9999"),
      {
        kind: "pick",
        select: () => {
          current = false;
          return "confirm";
        },
      },
    ]);
    const staleRes = await runModelSetup({
      screen: staleScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => current,
      mode: "login",
      target: { provider: "openai", modelId: "gpt-6-astra" },
    });
    expect(staleRes).toBeNull();
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
    expect(staleScreen.allVisibleText()).not.toContain("sk-stale-secret-9999");
  });

  it("aborts without writing if a user-defined group's endpoint concurrently changes to another host before save", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.onRequest = (method, path, count) => {
      // Between initial GET (count=1) and reload GET (count=2), another client points `mygw` elsewhere.
      if (method === "GET" && path === "/api/projects/default_project/models" && count === 2) {
        server.providers.set("mygw", {
          baseUrl: "https://different-host.example/v1",
          clientType: "openai-chat",
        });
      }
    };
    server.install();

    const secret = "sk-never-wrong-host-8888";
    const screen = new ScriptedScreen([
      pickById("__custom_endpoint__"),
      promptWith("https://expected-host.example/v1"),
      promptWith("mygw"),
      pickById("openai-chat"),
      promptWith("my-model"),
      promptWith(secret),
      pickById("confirm"),
    ]);

    const result = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(result).toBeNull();
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
    expect(server.providers.get("mygw")?.apiKey).toBeUndefined();
    expect(screen.notices.some((n) => n.tone === "error")).toBe(true);
    expect(screen.allVisibleText()).not.toContain(secret);
  });

  it("owns HTTP and network errors safely with fixed localized HTTP errors after secret entry and zero secret leakage", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    const secret = 'sk-leak+"test"/secret\\9999';
    const jsonEscaped = JSON.stringify(secret).slice(1, -1);
    server.nextError = {
      method: "PUT",
      path: "/api/projects/default_project/models/providers/openai",
      status: 500,
      code: "internal_error",
      message: `Upstream echoed ${secret} and ${encodeURIComponent(secret)} and ${jsonEscaped}`,
    };
    server.install();

    const screen = new ScriptedScreen([promptWith(secret), pickById("confirm")]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "openai", modelId: "gpt-6-astra" },
    });

    expect(res).toBeNull();
    expect(screen.notices).toHaveLength(1);
    expect(screen.notices[0]!.tone).toBe("error");
    expect(screen.notices[0]!.text).toContain("could not save credentials (HTTP 500)");
    expect(screen.notices[0]!.text).not.toContain("Upstream echoed");
    expect(screen.allVisibleText()).not.toContain(secret);
    expect(screen.allVisibleText()).not.toContain(encodeURIComponent(secret));
    expect(screen.allVisibleText()).not.toContain(jsonEscaped);

    // Same post-secret HTTP error in zh locale uses fixed Chinese copy without echoing server details.
    server.nextError = {
      method: "PUT",
      path: "/api/projects/default_project/models/providers/openai",
      status: 500,
      code: "internal_error",
      message: `Upstream echoed ${secret} and ${encodeURIComponent(secret)} and ${jsonEscaped}`,
    };
    const zhErrScreen = new ScriptedScreen([promptWith(secret), pickById("confirm")]);
    const zhErrRes = await runModelSetup({
      screen: zhErrScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "zh",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "openai", modelId: "gpt-6-astra" },
    });
    expect(zhErrRes).toBeNull();
    expect(zhErrScreen.notices).toHaveLength(1);
    expect(zhErrScreen.notices[0]!.tone).toBe("error");
    expect(zhErrScreen.notices[0]!.text).toContain("服务端拒绝或未能保存凭证（HTTP 500）");
    expect(zhErrScreen.notices[0]!.text).not.toContain("Upstream echoed");
    expect(zhErrScreen.allVisibleText()).not.toContain(secret);
    expect(zhErrScreen.allVisibleText()).not.toContain(encodeURIComponent(secret));
    expect(zhErrScreen.allVisibleText()).not.toContain(jsonEscaped);

    // 401 unauthorized error on initial GET is owned and localized cleanly.
    server.nextError = {
      method: "GET",
      status: 401,
      code: "unauthorized",
      message: "bad token",
    };
    const authScreen = new ScriptedScreen([]);
    const authRes = await runModelSetup({
      screen: authScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
    });
    expect(authRes).toBeNull();
    expect(authScreen.notices[0]?.text).toContain("401");

    // Network error on initial GET is also owned safely without throwing.
    server.throwNetworkOn = { method: "GET" };
    const netScreen = new ScriptedScreen([]);
    const netRes = await runModelSetup({
      screen: netScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
    });
    expect(netRes).toBeNull();
    expect(netScreen.notices[0]?.tone).toBe("error");
    expect(netScreen.notices[0]?.text).toContain("http://127.0.0.1:7368");
  });

  it("runs /login, /default, and /logout cleanly in zh locale with localized copy and no leaked keys", async () => {
    const server = new FakeModelsServer();
    seedStandardProject(server);
    server.install();

    const secret = "sk-zh-secret-13579";
    const loginScreen = new ScriptedScreen([
      pickById("provider:deepseek"),
      pickById("row:deepseek-v4"),
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.title).toContain("API Key");
          expect(opts.subtitle).toContain("服务端");
          expect(opts.subtitle).toContain("作用范围");
          expect(opts.subtitle).toContain("端点");
          return secret;
        },
      },
      pickById("confirm"),
      pickById("set"),
    ]);

    const loginRes = await runModelSetup({
      screen: loginScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "zh" satisfies ScreenLocale,
      isCurrent: () => true,
      mode: "login",
    });
    expect(loginRes).toEqual({ provider: "deepseek", modelId: "deepseek-v4" });
    expect(loginScreen.allVisibleText()).not.toContain(secret);
    expect(loginScreen.notices.some((n) => n.text.includes("已保存"))).toBe(true);

    const logoutScreen = new ScriptedScreen([pickById("provider:deepseek"), pickById("confirm")]);
    const logoutRes = await runModelSetup({
      screen: logoutScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "zh",
      isCurrent: () => true,
      mode: "logout",
    });
    expect(logoutRes).toBeNull();
    expect(server.providers.get("deepseek")?.apiKey).toBeUndefined();
    expect(logoutScreen.notices.some((n) => n.text.includes("已清除"))).toBe(true);
  });

  it("supports missing catalog preset restoration and clean error handling for 403 non-owner", async () => {
    const server = new FakeModelsServer();
    server.models = [];
    server.install();

    const secret = "sk-anthropic-preset-2468";
    const addScreen = new ScriptedScreen([
      pickById("provider:anthropic"),
      {
        kind: "pick",
        select: (opts) => {
          const firstPreset = opts.items.find((i) => i.id.startsWith("preset:"));
          expect(firstPreset).toBeDefined();
          return firstPreset!.id;
        },
      },
      promptWith(secret),
      pickById("confirm"),
      pickById("set"),
    ]);

    const added = await runModelSetup({
      screen: addScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(added?.provider).toBe("anthropic");
    expect(server.providers.get("anthropic")?.apiKey).toBe(secret);
    expect(
      server.models.some((m) => m.provider === "anthropic" && m.modelId === added!.modelId),
    ).toBe(true);
    expect(addScreen.allVisibleText()).not.toContain(secret);

    // 403 non-owner error on PUT /models/default is owned and formatted cleanly.
    server.nextError = {
      method: "PUT",
      path: "/api/projects/default_project/models/default",
      status: 403,
      code: "forbidden",
      message: "owner required",
    };
    server.defaultModel = undefined;
    const forbiddenScreen = new ScriptedScreen([
      pickById(`anthropic\0${added!.modelId}`),
      pickById("confirm"),
    ]);
    const forbiddenRes = await runModelSetup({
      screen: forbiddenScreen.asScreen(),
      client: makeClient(),
      projectId: "default_project",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
    });
    expect(forbiddenRes).toBeNull();
    expect(forbiddenScreen.notices[0]?.text).toContain("owner");
  });
});

// Sanity helper check: unused import guard ensures RunModelSetupOptions matches required signature.
export type _CheckOptionsContract = RunModelSetupOptions;
