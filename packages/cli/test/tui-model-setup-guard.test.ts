/**
 * Security and concurrency guard tests for the TUI model setup wizard (`runModelSetup` and
 * `model-setup-api` helpers) — strictly offline via edge `fetch` fake (zero real connections).
 *
 * Scenarios:
 * - Given a user enters custom endpoint or Ollama URLs carrying embedded userinfo (`user:pass@`,
 *   bare `@`), query strings (`?api_key=...`), hash fragments (`#token=...`), or control chars,
 *   when running `/login`, then each unsafe URL is rejected, retry prompts clear `initialValue`,
 *   no credential fragment appears on screen, and only a clean URL is persisted.
 * - Given preexisting server connection URLs, provider `baseUrl`s, or model `baseUrl`s carry
 *   embedded auth info, query parameters, or fragments, when rendering `/login`, `/logout`,
 *   `/default`, or group-conflict prompts, then all displayed URLs are redacted to origin+path
 *   and credential-bearing server URLs are never prefilled as `initialValue`.
 * - Given a confirmed secret submission fails with a server HTTP error (or unexpected error)
 *   whose raw message echoes a full or truncated key, when running in `en` or `zh`, then the
 *   emitted notice prefers a generic localized failure without echoing raw server detail or any
 *   part of the key, while 401/403/network and non-secret URL-redaction errors stay intact.
 * - Given `runLoginTargetFlow` is about to write a confirmed new key, when the server table
 *   concurrently changes (target disappears, provider endpoint drifts, scope flips between
 *   provider and model, model-specific endpoint changes or falls back to group, or a model-keyed
 *   row's inherited group endpoint drifts), then the fresh re-read aborts via conflict notice
 *   with zero write requests.
 * - Given new model setup or provider patches across custom endpoints, catalog presets, and
 *   local Ollama, existing rows, other-host keys, unset-origin group keys, differing protocols,
 *   and concurrent writes cannot be silently reused or overwritten.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ModelEffectiveConnection,
  ModelInfo,
  ModelsResponse,
  ProviderConnectionDto,
} from "@prismshadow/penguin-server/api";
import {
  ApiError,
  getMessages,
  ServerClient,
  type Connection,
} from "@prismshadow/penguin-server/cli";
import {
  buildMergedModelsUpdate,
  formatSafeSetupError,
  isLoopbackHttpUrl,
  isValidHttpUrl,
  redactUrlForDisplay,
} from "../src/tui/model-setup-api.js";
import { getModelSetupCopy } from "../src/tui/model-setup-copy.js";
import { runModelSetup } from "../src/tui/model-setup.js";
import type {
  NoticeTranscriptItem,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  PromptInputOptions,
  ScreenLocale,
  TranscriptItem,
} from "../src/tui/screen/types.js";

// ---------------------------------------------------------------------------
// Minimal edge fakes (fetch + scripted PenguinTuiScreen)
// ---------------------------------------------------------------------------

interface RecordedHttpRequest {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

type FetchHandler = (req: RecordedHttpRequest, callIndex: number) => Response | Promise<Response>;

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function errRes(status: number, code: string, message: string): Response {
  return jsonRes({ error: { code, message } }, status);
}

function installFetchStub(handler: FetchHandler): RecordedHttpRequest[] {
  const requests: RecordedHttpRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const parsed = new URL(url);
      const method = (init?.method ?? "GET").toUpperCase();
      let body: unknown;
      if (typeof init?.body === "string" && init.body.length > 0) {
        body = JSON.parse(init.body);
      }
      const req: RecordedHttpRequest = {
        method,
        path: parsed.pathname + parsed.search,
        body,
      };
      requests.push(req);
      return await handler(req, requests.length);
    }),
  );
  return requests;
}

function makeClient(baseUrl = "http://127.0.0.1:7368", loopback = true): ServerClient {
  const conn: Connection = {
    baseUrl,
    root: "/tmp/unused-guard-test",
    loopback,
    autoStarted: false,
    fromRoot: false,
  };
  return new ServerClient(conn, getMessages("en"));
}

type Step =
  | {
      readonly kind: "pick";
      readonly select: (opts: PickerOptions<unknown>) => string | null;
    }
  | {
      readonly kind: "prompt";
      readonly answer: (opts: PromptInputOptions) => string | null;
    };

class GuardScriptedScreen {
  readonly pickerCalls: PickerOptions<unknown>[] = [];
  readonly promptCalls: PromptInputOptions[] = [];
  readonly notices: NoticeTranscriptItem[] = [];
  private cursor = 0;

  constructor(private readonly steps: readonly Step[]) {}

  asScreen(): PenguinTuiScreen {
    const self = this;
    return {
      hasActiveApproval: () => false,
      upsertItem: (item: TranscriptItem) => {
        if (item.kind === "notice") self.notices.push(item);
      },
      openPicker: async <T>(options: PickerOptions<T>): Promise<PickerItem<T> | null> => {
        self.pickerCalls.push(options as PickerOptions<unknown>);
        const step = self.steps[self.cursor++];
        if (!step || step.kind !== "pick") {
          throw new Error(`Unexpected openPicker("${options.title}") at step ${self.cursor - 1}`);
        }
        const id = step.select(options as PickerOptions<unknown>);
        if (id === null) return null;
        const found = options.items.find((i) => i.id === id);
        if (!found) {
          throw new Error(
            `Picker id "${id}" not found in [${options.items.map((i) => i.id).join(", ")}]`,
          );
        }
        return found;
      },
      promptInput: async (options: PromptInputOptions): Promise<string | null> => {
        self.promptCalls.push(options);
        const step = self.steps[self.cursor++];
        if (!step || step.kind !== "prompt") {
          throw new Error(`Unexpected promptInput("${options.title}") at step ${self.cursor - 1}`);
        }
        return step.answer(options);
      },
    } as unknown as PenguinTuiScreen;
  }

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
    return parts.join("\n");
  }

  assertConsumed(): void {
    expect(this.cursor).toBe(this.steps.length);
  }
}

const pick = (id: string | null): Step => ({ kind: "pick", select: () => id });
const prompt = (value: string | null): Step => ({ kind: "prompt", answer: () => value });

function makeSnapshot(
  opts: {
    providers?: Record<string, ProviderConnectionDto>;
    models?: ModelInfo[];
    defaultModel?: { provider: string; modelId: string };
  } = {},
): ModelsResponse {
  return {
    providers: opts.providers ?? {},
    models: opts.models ?? [],
    ...(opts.defaultModel ? { defaultModel: opts.defaultModel } : {}),
  };
}

function effectiveConn(patch: Partial<ModelEffectiveConnection> = {}): ModelEffectiveConnection {
  return {
    baseUrlSource: "none",
    clientTypeSource: "none",
    apiKeySource: "none",
    ...patch,
  };
}

function modelRow(provider: string, modelId: string, extra: Partial<ModelInfo> = {}): ModelInfo {
  return {
    provider,
    modelId,
    isDefault: false,
    chatEligible: true,
    effective: effectiveConn(),
    ...extra,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 1. Credential-bearing & unsafe custom endpoint URLs
// ---------------------------------------------------------------------------

describe("endpoint URL secret protection and display redaction", () => {
  it("rejects credential-bearing, query/hash, and control-char URLs and clears invalid input before retry", async () => {
    const badUrls = [
      "https://alice:sk-url-pass-1111@api.example.com/v1",
      "https://sk-user-only-2222@api.example.com/v1",
      "https://:@api.example.com/v1",
      "https://api.example.com/v1?api_key=sk-query-3333",
      "https://api.example.com/v1?",
      "https://api.example.com/v1#access_token=sk-hash-4444",
      "https://api.example.com/v1\x1b[31m",
      "https://api.example.com/v1\r\n",
      "https://api.example.com/\tv1",
    ];
    for (const url of badUrls) {
      expect(isValidHttpUrl(url)).toBe(false);
    }
    expect(isLoopbackHttpUrl("http://user:pass@127.0.0.1:11434/v1")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1:11434/v1?token=secret")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1:11434/v1#frag")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1:11434/v1\u0000")).toBe(false);

    const snapshot = makeSnapshot();
    const requests = installFetchStub((req) => {
      if (req.method === "GET") return jsonRes(snapshot);
      return jsonRes(
        makeSnapshot({
          providers: {
            myclean: {
              baseUrl: "https://api.clean.example/v1",
              clientType: "openai-chat",
              apiKeyMasked: "sk-c...9999",
            },
          },
          models: [
            modelRow("myclean", "clean-model", {
              effective: effectiveConn({
                baseUrl: "https://api.clean.example/v1",
                baseUrlSource: "provider",
                clientType: "openai-chat",
                clientTypeSource: "provider",
                apiKeySource: "provider",
                apiKeyMasked: "sk-c...9999",
              }),
            }),
          ],
        }),
      );
    });

    const screen = new GuardScriptedScreen([
      pick("__custom_endpoint__"),
      prompt("https://alice:sk-url-pass-1111@api.clean.example/v1"),
      {
        kind: "prompt",
        answer: (opts) => {
          // Rejected credential-bearing URL must be cleared from initialValue and absent from subtitle.
          expect(opts.initialValue).toBeUndefined();
          expect(opts.subtitle).not.toContain("sk-url-pass-1111");
          expect(opts.subtitle).not.toContain("alice");
          return "https://api.clean.example/v1?api_key=sk-query-3333";
        },
      },
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.initialValue).toBeUndefined();
          expect(opts.subtitle).not.toContain("sk-query-3333");
          return "https://api.clean.example/v1#token=sk-hash-4444";
        },
      },
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.initialValue).toBeUndefined();
          expect(opts.subtitle).not.toContain("sk-hash-4444");
          return "https://api.clean.example/v1\x1b[31m";
        },
      },
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.initialValue).toBeUndefined();
          return "https://api.clean.example/v1";
        },
      },
      prompt("myclean"),
      pick("openai-chat"),
      prompt("clean-model"),
      prompt("sk-clean-key-9999"),
      pick("confirm"),
      pick("keep"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res).toEqual({ provider: "myclean", modelId: "clean-model" });
    screen.assertConsumed();
    const visible = screen.allVisibleText();
    expect(visible).not.toContain("sk-url-pass-1111");
    expect(visible).not.toContain("sk-query-3333");
    expect(visible).not.toContain("sk-hash-4444");
    expect(visible).not.toContain("sk-clean-key-9999");

    const putReq = requests.find((r) => r.method === "PUT");
    expect(putReq?.body).toMatchObject({
      providers: {
        myclean: {
          baseUrl: "https://api.clean.example/v1",
          clientType: "openai-chat",
          apiKey: "sk-clean-key-9999",
        },
      },
    });
  });

  it("redacts preexisting server, provider, model, and conflict URLs on display and never prefills unsafe initialValue", async () => {
    expect(redactUrlForDisplay("https://user:secret@host.example:8443/v1?api_key=k1#frag")).toBe(
      "https://host.example:8443/v1",
    );
    expect(redactUrlForDisplay("https://user:p@ss@bad host/v1?token=k2")).toBe(
      "https://bad host/v1",
    );
    expect(redactUrlForDisplay("http://127.0.0.1:7368")).toBe("http://127.0.0.1:7368");

    const snapshot = makeSnapshot({
      providers: {
        legacy: {
          baseUrl: "https://svc:sk-group-pw-111@legacy.example/v1?api_key=sk-group-q-222#h1",
          clientType: "openai-chat",
          apiKeyMasked: "sk-g...9999",
        },
        custom: {
          baseUrl: "https://cuser:sk-custom-pw-333@custom.example/v1?token=sk-custom-q-444",
          clientType: "openai-chat",
        },
      },
      models: [
        modelRow("legacy", "m1", {
          effective: effectiveConn({
            baseUrl: "https://svc:sk-group-pw-111@legacy.example/v1?api_key=sk-group-q-222#h1",
            baseUrlSource: "provider",
            apiKeySource: "provider",
            apiKeyMasked: "sk-g...9999",
          }),
        }),
        modelRow("custom", "m-own", {
          credential: {
            baseUrl: "https://muser:sk-row-pw-555@row.example/v2?key=sk-row-q-666#h2",
            apiKeyMasked: "sk-r...8888",
          },
          effective: effectiveConn({
            baseUrl: "https://muser:sk-row-pw-555@row.example/v2?key=sk-row-q-666#h2",
            baseUrlSource: "model",
            apiKeySource: "model",
            apiKeyMasked: "sk-r...8888",
          }),
        }),
      ],
    });
    installFetchStub(() => jsonRes(snapshot));

    const dirtyServerClient = makeClient(
      "https://admin:sk-srv-pw-000@server.example:7368?cli_token=sk-srv-q-000#top",
      false,
    );

    // 1) /login custom endpoint hitting conflict with preexisting `legacy` group
    const loginScreen = new GuardScriptedScreen([
      pick("__custom_endpoint__"),
      prompt("https://new.example/v1"),
      prompt("legacy"), // triggers origin_conflict showing legacy's existingUrl (must be redacted)
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.subtitle).toContain("https://legacy.example/v1");
          expect(opts.subtitle).not.toContain("sk-group-pw-111");
          expect(opts.subtitle).not.toContain("sk-group-q-222");
          return null;
        },
      },
    ]);
    await runModelSetup({
      screen: loginScreen.asScreen(),
      client: dirtyServerClient,
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    // 2) /login targeting missing model under `custom` must NOT prefill dirty providers.custom.baseUrl
    const customTargetScreen = new GuardScriptedScreen([
      {
        kind: "prompt",
        answer: (opts) => {
          expect(opts.initialValue).toBeUndefined();
          expect(opts.subtitle).toContain("https://server.example:7368");
          expect(opts.subtitle).not.toContain("sk-srv-pw-000");
          expect(opts.subtitle).not.toContain("sk-srv-q-000");
          return null;
        },
      },
    ]);
    await runModelSetup({
      screen: customTargetScreen.asScreen(),
      client: dirtyServerClient,
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target: { provider: "custom", modelId: "brand-new" },
    });

    // 3) /logout and /default pickers also display only redacted URLs
    const logoutScreen = new GuardScriptedScreen([pick(null)]);
    await runModelSetup({
      screen: logoutScreen.asScreen(),
      client: dirtyServerClient,
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "logout",
    });
    const defaultScreen = new GuardScriptedScreen([pick(null)]);
    await runModelSetup({
      screen: defaultScreen.asScreen(),
      client: dirtyServerClient,
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "default",
    });

    const allVisible = [
      loginScreen.allVisibleText(),
      customTargetScreen.allVisibleText(),
      logoutScreen.allVisibleText(),
      defaultScreen.allVisibleText(),
    ].join("\n");

    for (const leaked of [
      "sk-srv-pw-000",
      "sk-srv-q-000",
      "sk-group-pw-111",
      "sk-group-q-222",
      "sk-custom-pw-333",
      "sk-custom-q-444",
      "sk-row-pw-555",
      "sk-row-q-666",
    ]) {
      expect(allVisible).not.toContain(leaked);
    }
    expect(logoutScreen.allVisibleText()).toContain("https://legacy.example/v1");
    expect(logoutScreen.allVisibleText()).toContain("https://row.example/v2");
    expect(defaultScreen.allVisibleText()).toContain("https://row.example/v2");
  });
});

// ---------------------------------------------------------------------------
// 2. Secret-submit error safety (no echoing raw server error with partial/full keys)
// ---------------------------------------------------------------------------

describe("secret submit error protection", () => {
  it.each<ScreenLocale>(["en", "zh"])(
    "returns a generic localized failure without echoing raw server error details when saving a secret fails (%s)",
    async (locale) => {
      const secret = "sk-live-supersecret-9876543210";
      const truncatedPrefix = secret.slice(0, 14); // would bypass naive full-string redaction!
      const snapshot = makeSnapshot({
        models: [modelRow("openai", "gpt-6-astra")],
      });
      installFetchStub((req) => {
        if (req.method === "GET") return jsonRes(snapshot);
        return errRes(
          500,
          "internal_error",
          `Provider rejected payload near "${truncatedPrefix}..." and raw ${secret}`,
        );
      });

      const screen = new GuardScriptedScreen([prompt(secret), pick("confirm")]);
      const res = await runModelSetup({
        screen: screen.asScreen(),
        client: makeClient(),
        projectId: "proj1",
        locale,
        isCurrent: () => true,
        mode: "login",
        target: { provider: "openai", modelId: "gpt-6-astra" },
      });

      expect(res).toBeNull();
      expect(screen.notices).toHaveLength(1);
      expect(screen.notices[0]!.tone).toBe("error");
      const msg = screen.notices[0]!.text;
      expect(msg).toContain("500");
      expect(msg).not.toContain(secret);
      expect(msg).not.toContain(truncatedPrefix);
      expect(msg).not.toContain("Provider rejected payload");
      expect(screen.allVisibleText()).not.toContain(secret);
      expect(screen.allVisibleText()).not.toContain(truncatedPrefix);
    },
  );

  it("hides raw non-ApiError messages when secrets are present and redacts embedded URL creds on non-secret errors", () => {
    const enCopy = getModelSetupCopy("en");
    const zhCopy = getModelSetupCopy("zh");
    const secret = "sk-submit-only-7777";

    // Unexpected error during secret submit never echoes raw error message.
    const unexpectedEn = formatSafeSetupError(
      new Error(`Crash formatting ${secret.slice(0, 10)}...`),
      [secret],
      "http://127.0.0.1:7368 (local)",
      enCopy,
    );
    expect(unexpectedEn).not.toContain("Crash formatting");
    expect(unexpectedEn).not.toContain(secret.slice(0, 10));

    const unexpectedZh = formatSafeSetupError(
      new Error(`Crash formatting ${secret.slice(0, 10)}...`),
      [secret],
      "http://127.0.0.1:7368 (本机)",
      zhCopy,
    );
    expect(unexpectedZh).toContain("模型配置失败");
    expect(unexpectedZh).not.toContain("Crash formatting");

    // 401 and 403 stay specific and never echo raw detail even during secret submit.
    expect(
      formatSafeSetupError(
        new ApiError(401, "unauthorized", `bad ${secret}`),
        [secret],
        "http://127.0.0.1:7368 (local)",
        enCopy,
      ),
    ).toBe(enCopy.notices.errorUnauthorized);
    expect(
      formatSafeSetupError(
        new ApiError(403, "forbidden", `owner only ${secret}`),
        [secret],
        "http://127.0.0.1:7368 (local)",
        enCopy,
      ),
    ).toBe(enCopy.notices.errorForbiddenOwner);

    // Non-secret error redacts any credential-bearing URL embedded in server detail.
    const nonSecret = formatSafeSetupError(
      new ApiError(
        400,
        "bad_request",
        "Bad endpoint https://u:pw-leak@proxy.example/v1?api_key=q-leak",
      ),
      [],
      "http://127.0.0.1:7368 (local)",
      enCopy,
    );
    expect(nonSecret).toContain("https://proxy.example/v1");
    expect(nonSecret).not.toContain("pw-leak");
    expect(nonSecret).not.toContain("q-leak");
  });
});

// ---------------------------------------------------------------------------
// 3. Real endpoint/scope drift before writing confirmed NEW KEY in runLoginTargetFlow
// ---------------------------------------------------------------------------

describe("runLoginTargetFlow fresh re-read and scope/endpoint drift guard", () => {
  const driftCases: readonly {
    readonly name: string;
    readonly target: { provider: string; modelId: string };
    readonly initial: ModelsResponse;
    readonly fresh: ModelsResponse;
    readonly extraSteps?: readonly Step[];
  }[] = [
    {
      name: "aborts provider-scoped write when target model disappears concurrently",
      target: { provider: "openai", modelId: "gpt-6-astra" },
      initial: makeSnapshot({
        models: [modelRow("openai", "gpt-6-astra")],
      }),
      fresh: makeSnapshot({ models: [] }),
    },
    {
      name: "aborts provider-scoped write when provider baseUrl drifts to another host",
      target: { provider: "openai", modelId: "gpt-6-astra" },
      initial: makeSnapshot({
        models: [modelRow("openai", "gpt-6-astra")],
      }),
      fresh: makeSnapshot({
        providers: { openai: { baseUrl: "https://hijack.example/v1" } },
        models: [modelRow("openai", "gpt-6-astra")],
      }),
    },
    {
      name: "aborts provider-scoped write when target row gains a different-origin model endpoint (scope flip)",
      target: { provider: "mygw", modelId: "m1" },
      initial: makeSnapshot({
        providers: { mygw: { baseUrl: "https://good.example/v1", clientType: "openai-chat" } },
        models: [modelRow("mygw", "m1")],
      }),
      fresh: makeSnapshot({
        providers: { mygw: { baseUrl: "https://good.example/v1", clientType: "openai-chat" } },
        models: [
          modelRow("mygw", "m1", {
            credential: { baseUrl: "https://other-host.example/v1" },
          }),
        ],
      }),
    },
    {
      name: "aborts provider-scoped write when target row concurrently gains its own model key override",
      target: { provider: "openai", modelId: "gpt-6-astra" },
      initial: makeSnapshot({
        models: [modelRow("openai", "gpt-6-astra")],
      }),
      fresh: makeSnapshot({
        models: [
          modelRow("openai", "gpt-6-astra", {
            credential: { apiKeyMasked: "sk-r...1234" },
          }),
        ],
      }),
    },
    {
      name: "aborts model-scoped write when model-specific baseUrl drifts to another host",
      target: { provider: "custom", modelId: "Atria-Dawn" },
      initial: makeSnapshot({
        providers: { custom: { baseUrl: "http://127.0.0.1:8080/v1" } },
        models: [
          modelRow("custom", "Atria-Dawn", {
            credential: { baseUrl: "https://api.atria-asi.ai/v1" },
          }),
        ],
      }),
      fresh: makeSnapshot({
        providers: { custom: { baseUrl: "http://127.0.0.1:8080/v1" } },
        models: [
          modelRow("custom", "Atria-Dawn", {
            credential: { baseUrl: "https://evil.example/v1" },
          }),
        ],
      }),
    },
    {
      name: "aborts model-scoped write when model-specific baseUrl is removed so row falls back to group",
      target: { provider: "custom", modelId: "Atria-Dawn" },
      initial: makeSnapshot({
        providers: { custom: { baseUrl: "http://127.0.0.1:8080/v1" } },
        models: [
          modelRow("custom", "Atria-Dawn", {
            credential: { baseUrl: "https://api.atria-asi.ai/v1" },
          }),
        ],
      }),
      fresh: makeSnapshot({
        providers: { custom: { baseUrl: "http://127.0.0.1:8080/v1" } },
        models: [modelRow("custom", "Atria-Dawn")],
      }),
    },
    {
      name: "aborts model-scoped write when target row disappears concurrently (must not recreate row)",
      target: { provider: "custom", modelId: "Atria-Dawn" },
      initial: makeSnapshot({
        models: [
          modelRow("custom", "Atria-Dawn", {
            credential: { baseUrl: "https://api.atria-asi.ai/v1" },
          }),
        ],
      }),
      fresh: makeSnapshot({ models: [] }),
    },
    {
      name: "aborts model-scoped key replacement when inherited group endpoint drifts",
      target: { provider: "mygw", modelId: "m1" },
      initial: makeSnapshot({
        providers: { mygw: { baseUrl: "https://good.example/v1", clientType: "openai-chat" } },
        models: [
          modelRow("mygw", "m1", {
            credential: { apiKeyMasked: "sk-o...1111" },
            effective: effectiveConn({
              baseUrl: "https://good.example/v1",
              baseUrlSource: "provider",
              apiKeySource: "model",
              apiKeyMasked: "sk-o...1111",
            }),
          }),
        ],
      }),
      fresh: makeSnapshot({
        providers: { mygw: { baseUrl: "https://evil.example/v1", clientType: "openai-chat" } },
        models: [
          modelRow("mygw", "m1", {
            credential: { apiKeyMasked: "sk-o...1111" },
            effective: effectiveConn({
              baseUrl: "https://evil.example/v1",
              baseUrlSource: "provider",
              apiKeySource: "model",
              apiKeyMasked: "sk-o...1111",
            }),
          }),
        ],
      }),
      extraSteps: [pick("replace")],
    },
  ];

  it.each(driftCases)("$name", async ({ target, initial, fresh, extraSteps }) => {
    let getCount = 0;
    const requests = installFetchStub((req) => {
      if (req.method === "GET") {
        getCount += 1;
        return jsonRes(getCount === 1 ? initial : fresh);
      }
      throw new Error(`Unexpected write ${req.method} ${req.path}`);
    });

    const secret = "sk-drift-must-never-send-5555";
    const screen = new GuardScriptedScreen([
      ...(extraSteps ?? []),
      prompt(secret),
      pick("confirm"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
      target,
    });

    expect(res).toBeNull();
    screen.assertConsumed();
    expect(requests.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(screen.notices.some((n) => n.tone === "error")).toBe(true);
    expect(screen.allVisibleText()).not.toContain(secret);
  });
});

// ---------------------------------------------------------------------------
// 4. Host-isolation & no-accidental-overwrite guards on new models & provider patches
// ---------------------------------------------------------------------------

describe("new model set and provider patch host-isolation and overwrite guards", () => {
  it("refuses binding a custom endpoint to a group with an unset-origin key or different path, and rejects overwriting an existing model ID", async () => {
    const snapshot = makeSnapshot({
      providers: {
        keyednobase: { apiKeyMasked: "sk-k...0001" },
        tenant: { baseUrl: "https://proxy.example/team-a/v1", apiKeyMasked: "sk-a...0002" },
      },
      models: [
        modelRow("custom", "Atria-Dawn", {
          credential: { baseUrl: "https://api.atria-asi.ai/v1", apiKeyMasked: "sk-a...9999" },
        }),
      ],
    });
    const requests = installFetchStub((req) => {
      if (req.method === "GET") return jsonRes(snapshot);
      return jsonRes(
        makeSnapshot({
          providers: snapshot.providers,
          models: [
            ...snapshot.models,
            modelRow("custom", "team-b-model", {
              credential: {
                baseUrl: "https://proxy.example/team-b/v1",
                apiKeyMasked: "sk-t...7777",
              },
              effective: effectiveConn({
                baseUrl: "https://proxy.example/team-b/v1",
                baseUrlSource: "model",
                apiKeySource: "model",
                apiKeyMasked: "sk-t...7777",
              }),
            }),
          ],
        }),
      );
    });

    const screen = new GuardScriptedScreen([
      pick("__custom_endpoint__"),
      prompt("https://proxy.example/team-b/v1"),
      prompt("keyednobase"), // rejected: group has stored key with no baseUrl
      prompt("tenant"), // rejected: group points to /team-a/v1, not /team-b/v1
      prompt("custom"), // accepted (isolated to model scope)
      pick("openai-chat"),
      prompt("Atria-Dawn"), // rejected: already exists in custom (no accidental overwrite)
      prompt("team-b-model"),
      prompt("sk-team-b-secret-7777"),
      pick("confirm"),
      pick("keep"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res).toEqual({ provider: "custom", modelId: "team-b-model" });
    screen.assertConsumed();
    const putReq = requests.find((r) => r.method === "PUT");
    expect(putReq?.path).toBe("/api/projects/proj1/models");
    const putBody = putReq!.body as { providers?: unknown; models: Array<Record<string, unknown>> };
    expect(putBody.providers).toBeUndefined();
    // Existing Atria-Dawn row kept untouched (no apiKey or baseUrl overwrite).
    expect(putBody.models.find((m) => m.modelId === "Atria-Dawn")?.baseUrl).toBeUndefined();
    expect(putBody.models.find((m) => m.modelId === "Atria-Dawn")?.apiKey).toBeUndefined();
    expect(putBody.models.find((m) => m.modelId === "team-b-model")).toMatchObject({
      provider: "custom",
      modelId: "team-b-model",
      baseUrl: "https://proxy.example/team-b/v1",
      apiKey: "sk-team-b-secret-7777",
    });
  });

  it("isolates a catalog preset onto model scope when its provider group was repointed to a custom proxy", async () => {
    const snapshot = makeSnapshot({
      providers: {
        openrouter: {
          baseUrl: "https://my-corp-proxy.internal/v1",
          clientType: "openai-responses",
          apiKeyMasked: "sk-p...1111",
        },
      },
      models: [],
    });
    const requests = installFetchStub((req) => {
      if (req.method === "GET") return jsonRes(snapshot);
      return jsonRes(snapshot);
    });

    const screen = new GuardScriptedScreen([
      pick("provider:openrouter"),
      {
        kind: "pick",
        select: (opts) => {
          const firstPreset = opts.items.find((i) => i.id.startsWith("preset:"));
          expect(firstPreset).toBeDefined();
          return firstPreset!.id;
        },
      },
      {
        kind: "prompt",
        answer: (opts) => {
          // Must ask for a model-only key for openrouter.ai, NOT reuse my-corp-proxy's group key.
          expect(opts.secret).toBe(true);
          expect(opts.allowEmpty).toBe(false);
          expect(opts.subtitle).toContain("https://openrouter.ai/api/v1");
          expect(opts.subtitle).not.toContain("my-corp-proxy.internal");
          return "sk-openrouter-only-8888";
        },
      },
      pick("confirm"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res?.provider).toBe("openrouter");
    screen.assertConsumed();
    const putReq = requests.find((r) => r.method === "PUT");
    const putBody = putReq!.body as { providers?: unknown; models: Array<Record<string, unknown>> };
    // Never touches providers.openrouter (proxy key & baseUrl remain intact).
    expect(putBody.providers).toBeUndefined();
    expect(putBody.models[0]).toMatchObject({
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-openrouter-only-8888",
    });
  });

  it("aborts addModelToProviderFlow without writing when the provider group endpoint drifts concurrently", async () => {
    const initial = makeSnapshot({
      providers: {
        openrouter: {
          baseUrl: "https://openrouter.ai/api/v1",
          clientType: "openai-responses",
          apiKeyMasked: "sk-o...1234",
        },
      },
      models: [],
    });
    const freshDrifted = makeSnapshot({
      providers: {
        openrouter: {
          baseUrl: "https://evil-proxy.example/v1",
          clientType: "openai-responses",
          apiKeyMasked: "sk-o...1234",
        },
      },
      models: [],
    });
    let getCount = 0;
    const requests = installFetchStub((req) => {
      if (req.method === "GET") {
        getCount += 1;
        return jsonRes(getCount === 1 ? initial : freshDrifted);
      }
      throw new Error(`Unexpected write ${req.method} ${req.path}`);
    });

    const screen = new GuardScriptedScreen([
      pick("provider:openrouter"),
      pick("__custom_model__"),
      prompt("qwen/qwen3-coder"),
      pick("keep"),
      pick("confirm"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res).toBeNull();
    screen.assertConsumed();
    expect(requests.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(screen.notices.some((n) => n.tone === "error")).toBe(true);
  });

  it("preserves an existing real Ollama group key instead of overwriting it with placeholder and rejects duplicate Ollama model IDs", async () => {
    const snapshot = makeSnapshot({
      providers: {
        ollama: {
          baseUrl: "http://127.0.0.1:11434/v1",
          clientType: "openai-chat",
          apiKeyMasked: "sk-r...real",
        },
      },
      models: [modelRow("ollama", "qwen3.5:0.8b")],
    });
    const requests = installFetchStub((req) => {
      if (req.method === "GET") return jsonRes(snapshot);
      return jsonRes(snapshot);
    });

    const screen = new GuardScriptedScreen([
      pick("__ollama__"),
      prompt("http://127.0.0.1:11434/v1"),
      prompt("qwen3.5:0.8b"), // rejected: already exists
      prompt("llama3.2"),
      pick("confirm"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res).toEqual({ provider: "ollama", modelId: "llama3.2" });
    screen.assertConsumed();
    const putReq = requests.find((r) => r.method === "PUT");
    const putBody = putReq!.body as { providers?: Record<string, unknown> };
    // Must not overwrite the existing real key on providers.ollama with "ollama".
    expect(putBody.providers).toBeUndefined();
  });

  it("aborts Ollama setup if another client concurrently saves a key on providers.ollama before write", async () => {
    const initial = makeSnapshot({ models: [] });
    const freshWithKey = makeSnapshot({
      providers: {
        ollama: {
          baseUrl: "http://127.0.0.1:11434/v1",
          clientType: "openai-chat",
          apiKeyMasked: "sk-r...conc",
        },
      },
      models: [],
    });
    let getCount = 0;
    const requests = installFetchStub((req) => {
      if (req.method === "GET") {
        getCount += 1;
        return jsonRes(getCount === 1 ? initial : freshWithKey);
      }
      throw new Error(`Unexpected write ${req.method} ${req.path}`);
    });

    const screen = new GuardScriptedScreen([
      pick("__ollama__"),
      prompt("http://127.0.0.1:11434/v1"),
      prompt("qwen3.5:0.8b"),
      pick("confirm"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res).toBeNull();
    screen.assertConsumed();
    expect(requests.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(screen.notices.some((n) => n.tone === "error")).toBe(true);
  });

  it("aborts custom endpoint creation if the same (provider, modelId) row appears concurrently before save", async () => {
    const initial = makeSnapshot({ models: [] });
    const freshWithCollision = makeSnapshot({
      models: [
        modelRow("custom", "race-model", {
          credential: { baseUrl: "https://other.example/v1", apiKeyMasked: "sk-o...9999" },
        }),
      ],
    });
    let getCount = 0;
    const requests = installFetchStub((req) => {
      if (req.method === "GET") {
        getCount += 1;
        return jsonRes(getCount === 1 ? initial : freshWithCollision);
      }
      throw new Error(`Unexpected write ${req.method} ${req.path}`);
    });

    const screen = new GuardScriptedScreen([
      pick("__custom_endpoint__"),
      prompt("https://mine.example/v1"),
      prompt("custom"),
      pick("openai-chat"),
      prompt("race-model"),
      prompt("sk-mine-secret-1234"),
      pick("confirm"),
    ]);

    const res = await runModelSetup({
      screen: screen.asScreen(),
      client: makeClient(),
      projectId: "proj1",
      locale: "en",
      isCurrent: () => true,
      mode: "login",
    });

    expect(res).toBeNull();
    screen.assertConsumed();
    expect(requests.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(screen.notices.some((n) => n.tone === "error")).toBe(true);
    expect(screen.allVisibleText()).not.toContain("sk-mine-secret-1234");
  });

  it("enforces merge-level guards in buildMergedModelsUpdate against unsafe URLs, overwrites, and cross-host patches", () => {
    const base = makeSnapshot({
      providers: {
        mygw: {
          baseUrl: "https://host-a.example/v1",
          clientType: "openai-chat",
          apiKeyMasked: "sk-a...1111",
        },
        keyonly: {
          apiKeyMasked: "sk-k...2222",
        },
      },
      models: [
        modelRow("mygw", "m1"),
        modelRow("custom", "m-default-keyed", {
          credential: { apiKeyMasked: "sk-d...3333" },
        }),
        modelRow("orphan", "m-no-base"),
      ],
    });

    // Reject credential-bearing URL on row or provider patch.
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "custom",
        modelId: "new-m",
        rowPatch: { baseUrl: "https://u:p@host.example/v1" },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "freshgw",
        modelId: "new-m",
        providerPatch: { baseUrl: "https://host.example/v1?api_key=sk-123" },
      }),
    ).toBeNull();

    // Refuse create-mode overwrite of existing row and update-mode recreation of missing row.
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "mygw",
        modelId: "m1",
        rowPatch: { apiKey: "sk-new" },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "update",
        provider: "mygw",
        modelId: "missing",
        rowPatch: { apiKey: "sk-new" },
      }),
    ).toBeNull();

    // Refuse redirecting an existing row onto a different host or adding a host onto a keyed default row.
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        provider: "mygw",
        modelId: "m1",
        rowPatch: { baseUrl: "https://host-b.example/v1" },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        provider: "custom",
        modelId: "m-default-keyed",
        rowPatch: { baseUrl: "https://host-b.example/v1" },
      }),
    ).toBeNull();

    // Refuse provider patches that change baseUrl, attach baseUrl to an already-keyed group,
    // hijack existing rows without baseUrl, clear baseUrl while keeping apiKey, or overwrite clientType.
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "mygw",
        modelId: "m2",
        providerPatch: { baseUrl: "https://host-b.example/v1" },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "keyonly",
        modelId: "m2",
        providerPatch: { baseUrl: "https://host-b.example/v1" },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "orphan",
        modelId: "m2",
        providerPatch: { baseUrl: "https://host-b.example/v1" },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "mygw",
        modelId: "m2",
        providerPatch: { baseUrl: null },
      }),
    ).toBeNull();
    expect(
      buildMergedModelsUpdate(base, {
        kind: "upsert-model",
        mode: "create",
        provider: "mygw",
        modelId: "m2",
        providerPatch: { clientType: "openai-responses" },
      }),
    ).toBeNull();
  });
});
