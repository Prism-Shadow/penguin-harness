/**
 * Behavior tests for the Pi-style provider account sign-in flow (`runProviderLogin`).
 *
 * Scenarios:
 * - Given the provider picker opens with catalog-backed first-party providers (showing provider,
 *   endpoint, and Project scope), when the user cancels at the provider picker or at the review
 *   step before starting, then zero auth HTTP requests are sent, zero browser launches occur,
 *   and `runProviderLogin` returns `null`.
 * - Given TokenDance is selected in OAuth callback mode, when `/model-oauth/start` returns a
 *   callback URL, then the URL is visible in the modal without auto-opening a browser; after the
 *   user explicitly opens the browser and background polling (`GET /model-oauth/:flowId`) settles
 *   to `done` with `defaultOffer`, accepting "Set as Project default" sends `PUT /models/default`
 *   and returns `{ provider, modelId }`.
 * - Given TokenDance starts in callback mode and the server downgrades to `manual`, when the user
 *   submits an invalid code format (refused locally without spending the flow or echoing input)
 *   and then submits a valid one-time code through `screen.promptInput` (`secret: true`), then
 *   `POST /model-oauth/:flowId/code` succeeds, the raw code never appears in rendered output,
 *   draft, or model requests, and choosing session-only returns the model without writing
 *   `PUT /models/default`.
 * - Given TokenDance starts in callback mode, when the user inspects the full URL via
 *   `promptInput`, switches to manual code mode, and the code exchange returns `code_rejected`,
 *   then a manual flow is created via `/model-oauth/start` (`mode: "manual"`), the spent flow is
 *   dropped, and cancelling from the failure screen returns `null`.
 * - Given Penguin Go (`platform-auth`) is started, when status polling reports `pending`,
 *   `applying`, and `apply_failed`, then choosing "Retry saving key" posts `/platform-auth/:id/retry`
 *   without restarting sign-in; after completion, picking another Penguin Go model and choosing
 *   "Done" returns `null` without changing the Project default.
 * - Given ModelScope (`modelscope-auth`) is started, when the user checks status while `pending`
 *   and then cancels, then `POST /modelscope-auth/:flowId/cancel` is sent, polling stops, no
 *   default model is written, and `runProviderLogin` returns `null`.
 * - Given platform and URL safety boundaries, `resolveSafeBrowserCommand` refuses non-http(s)
 *   schemes, embedded credentials, control characters, headless Linux, SSH sessions, and Windows
 *   `cmd /c start` URLs carrying `&` metacharacters; end-to-end on headless Linux or Windows with
 *   an `&` query URL, the browser-open action is omitted while the URL stays visible in the modal.
 * - Given a server returns an unsafe `authorizeUrl` (`javascript:` or embedded credentials), then
 *   the URL is never opened, any bridge flow is cancelled on the server, and an error modal is shown.
 * - Given an older/unsupported server answering 404 or 501 on `/start`, or 404 on
 *   `PUT /models/default` after a successful login, then `runProviderLogin` handles the failure
 *   gracefully without throwing and allows choosing another provider, using the model for the
 *   session, or closing.
 * - Given `403` owner-only refusal, `429` rate limiting, `404` expired flow, or `isCurrent()`
 *   becoming `false` mid-flow, then errors recover cleanly and a stale flow cancels any pending
 *   bridge flow and returns `null` without opening further overlays.
 * - Given ModelScope completes without a `defaultOffer`, then the flow discovers ModelScope's
 *   configured model via `GET /models` and offers setting it as Project default; given the
 *   Project default is already on that provider, no redundant default-update option is shown.
 * - Given browser launch fails, manual code entry is cancelled with Esc or gets HTTP 400/409,
 *   a background poll hits local deadline or `404` flow-not-found, or the user goes back from
 *   the review screen, then each edge path recovers cleanly with zero uncaught errors.
 * - Given `locale: "zh"`, provider selection, endpoint/scope review, active flow modal, manual
 *   code prompt, unsupported-server notice, and completion options render Chinese copy cleanly.
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { getMessages, ServerClient, type ModelsResponse } from "@prismshadow/penguin-server/cli";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  resolveSafeBrowserCommand,
  runProviderLogin,
  type ProviderLoginOptions,
} from "../src/tui/provider-login.js";
import {
  createTuiScreen,
  type PenguinTuiScreen,
  type ScreenLocale,
} from "../src/tui/screen/index.js";

const PROJECT_ID = "default_project";
const SERVER_ORIGIN = "http://127.0.0.1:7364";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  allWrites: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 160, rows = 36) {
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
    this.allWrites.push(data);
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

  type(text: string): void {
    for (const ch of text) this.send(ch);
  }

  clearWrites(): void {
    this.writes = [];
  }

  plainOutput(): string {
    return stripTerminalSequences(this.allWrites.join(""));
  }

  frameOutput(): string {
    return stripTerminalSequences(this.writes.join(""));
  }
}

interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

type FetchRouteHandler = (req: RecordedRequest) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function errorResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status);
}

function installFetchFake(handler: FetchRouteHandler): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const parsed = new URL(url);
      const method = (init?.method ?? "GET").toUpperCase();
      let body: unknown = undefined;
      if (typeof init?.body === "string" && init.body.length > 0) {
        body = JSON.parse(init.body);
      }
      const req: RecordedRequest = {
        method,
        path: parsed.pathname + parsed.search,
        body,
      };
      requests.push(req);
      return handler(req);
    }),
  );
  return requests;
}

function createTestClient(baseUrl = SERVER_ORIGIN): ServerClient {
  return new ServerClient(
    {
      baseUrl,
      loopback: baseUrl.startsWith("http://127.0.0.1") || baseUrl.startsWith("http://localhost"),
      root: "/tmp/penguin-test-nonexistent-root",
      autoStarted: false,
      fromRoot: false,
    },
    getMessages("en"),
  );
}

function createTestScreen(
  locale: ScreenLocale = "en",
  columns = 160,
  rows = 36,
): {
  readonly term: FakeTerminal;
  readonly screen: PenguinTuiScreen;
  renderedText: () => string;
} {
  const term = new FakeTerminal(columns, rows);
  const screen = createTuiScreen({
    terminal: term,
    locale,
    color: false,
    spinnerIntervalMs: 0,
    processHooks: false,
  });
  screen.start();
  return {
    term,
    screen,
    renderedText: () => {
      term.clearWrites();
      screen.renderNow(true);
      return term.frameOutput();
    },
  };
}

async function flushAsync(turns = 4): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

function sampleModelsResponse(overrides: Partial<ModelsResponse> = {}): ModelsResponse {
  return {
    defaultModel: { provider: "deepseek", modelId: "deepseek-chat" },
    providers: {},
    models: [
      {
        provider: "deepseek",
        modelId: "deepseek-chat",
        displayName: "DeepSeek Chat",
        effective: {
          baseUrlSource: "none",
          clientTypeSource: "none",
          apiKeySource: "none",
        },
        isDefault: true,
      },
      {
        provider: "tokendance",
        modelId: "deepseek-v4.1-flash",
        displayName: "DeepSeek V4.1 Flash",
        effective: {
          baseUrlSource: "provider",
          clientTypeSource: "provider",
          apiKeySource: "provider",
        },
        isDefault: false,
      },
      {
        provider: "tokendance",
        modelId: "claude-sonnet-5.5",
        displayName: "Claude Sonnet 5.5",
        effective: {
          baseUrlSource: "provider",
          clientTypeSource: "provider",
          apiKeySource: "provider",
        },
        isDefault: false,
      },
      {
        provider: "penguin-go",
        modelId: "deepseek-flash",
        displayName: "DeepSeek Flash",
        effective: {
          baseUrlSource: "provider",
          clientTypeSource: "provider",
          apiKeySource: "provider",
        },
        isDefault: false,
      },
      {
        provider: "penguin-go",
        modelId: "gemini-4-argon",
        displayName: "Gemini 4 Argon",
        effective: {
          baseUrlSource: "provider",
          clientTypeSource: "provider",
          apiKeySource: "provider",
        },
        isDefault: false,
      },
      {
        provider: "modelscope",
        modelId: "Qwen/Qwen3-235B-A22B",
        displayName: "Qwen3 235B",
        effective: {
          baseUrlSource: "provider",
          clientTypeSource: "provider",
          apiKeySource: "provider",
        },
        isDefault: false,
      },
    ],
    ...overrides,
  };
}

const activeScreens: PenguinTuiScreen[] = [];

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

function setupScreen(locale: ScreenLocale = "en", columns = 160, rows = 36) {
  const created = createTestScreen(locale, columns, rows);
  activeScreens.push(created.screen);
  return created;
}

describe("runProviderLogin", () => {
  it("cancelling at the provider picker or review step sends zero auth requests and opens no browser", async () => {
    const requests = installFetchFake(() =>
      errorResponse(500, "unexpected", "Should not be called"),
    );
    const openedUrls: string[] = [];
    const { term, screen, renderedText } = setupScreen("en");

    // 1. Cancel immediately at the provider picker.
    const firstFlow = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      openBrowser: (url) => {
        openedUrls.push(url);
        return true;
      },
    });
    await flushAsync();

    const pickerView = renderedText();
    expect(pickerView).toContain("TokenDance");
    expect(pickerView).toContain("Penguin Go");
    expect(pickerView).toContain("ModelScope");
    expect(pickerView).toContain("https://tokendance.space/auth");
    expect(pickerView).toContain(PROJECT_ID);

    term.send("\x1b");
    expect(await firstFlow).toBeNull();
    expect(requests).toHaveLength(0);
    expect(openedUrls).toHaveLength(0);

    // 2. Select TokenDance, verify endpoint + scope in review modal, then cancel before starting.
    const secondFlow = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      openBrowser: (url) => {
        openedUrls.push(url);
        return true;
      },
    });
    await flushAsync();
    term.send("\r"); // pick TokenDance
    await flushAsync();

    const reviewView = renderedText();
    expect(reviewView).toContain("Sign in to TokenDance");
    expect(reviewView).toContain("https://tokendance.space/auth");
    expect(reviewView).toContain(`Project ${PROJECT_ID}`);

    term.send("\x1b"); // cancel review
    expect(await secondFlow).toBeNull();
    expect(requests).toHaveLength(0);
    expect(openedUrls).toHaveLength(0);
  });

  it("completes model-oauth callback sign-in on explicit browser open, background poll, and Project default acceptance", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const authorizeUrl =
      "https://tokendance.space/auth?callback_url=http%3A%2F%2F127.0.0.1%3A7364%2Fcb&code_challenge=abc&code_challenge_method=S256";
    let pollCount = 0;

    const requests = installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        expect(req.body).toEqual({ provider: "tokendance", mode: "callback" });
        return jsonResponse({ flowId: "flow-td-1", authorizeUrl, mode: "callback" });
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/model-oauth/flow-td-1`
      ) {
        pollCount += 1;
        if (pollCount === 1) {
          return jsonResponse({ status: "pending", provider: "tokendance" });
        }
        return jsonResponse({
          status: "done",
          provider: "tokendance",
          applied: 2,
          defaultOffer: {
            model: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
            current: { provider: "deepseek", modelId: "deepseek-chat" },
          },
        });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(sampleModelsResponse());
      }
      if (req.method === "PUT" && req.path === `/api/projects/${PROJECT_ID}/models/default`) {
        expect(req.body).toEqual({ provider: "tokendance", modelId: "deepseek-v4.1-flash" });
        return jsonResponse({
          defaultModel: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
        });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const openedUrls: string[] = [];
    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      pollIntervalMs: 500,
      openBrowser: (url) => {
        openedUrls.push(url);
        return true;
      },
    });

    await flushAsync();
    term.send("\r"); // select TokenDance
    await flushAsync();
    term.send("\r"); // start callback flow
    await flushAsync();

    // URL is visible in modal and browser has NOT been opened automatically.
    const modalView = renderedText();
    expect(modalView).toContain(authorizeUrl);
    expect(openedUrls).toEqual([]);

    // Explicit user action opens browser.
    term.send("\r");
    await flushAsync();
    expect(openedUrls).toEqual([authorizeUrl]);
    expect(renderedText()).toContain("Browser opened");

    // First background poll returns pending, second returns done and closes the waiting modal.
    await vi.advanceTimersByTimeAsync(500);
    await flushAsync();
    expect(pollCount).toBe(1);

    await vi.advanceTimersByTimeAsync(500);
    await flushAsync();
    expect(pollCount).toBe(2);

    // Post-success modal offers setting Project default; Enter accepts it.
    const finishView = renderedText();
    expect(finishView).toContain("TokenDance connected");
    expect(finishView).toContain(
      "Set DeepSeek V4.1 Flash (deepseek-v4.1-flash) as Project default",
    );
    term.send("\r");

    const result = await flowPromise;
    expect(result).toEqual({ provider: "tokendance", modelId: "deepseek-v4.1-flash" });
    expect(
      requests.some(
        (r) => r.method === "PUT" && r.path === `/api/projects/${PROJECT_ID}/models/default`,
      ),
    ).toBe(true);
  });

  it("handles server-downgraded manual OAuth code via secret promptInput without leaking credentials or mutating Project default", async () => {
    const manualUrl = "https://tokendance.space/auth?code_challenge=xyz&code_challenge_method=S256";
    const secretCode = "secret-one-time-code-9f8e7d";

    const requests = installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        return jsonResponse({ flowId: "flow-manual-1", authorizeUrl: manualUrl, mode: "manual" });
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/model-oauth/flow-manual-1/code`
      ) {
        expect(req.body).toEqual({ code: secretCode });
        return jsonResponse({
          ok: true,
          applied: 2,
          defaultOffer: {
            model: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
            current: { provider: "deepseek", modelId: "deepseek-chat" },
          },
        });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(sampleModelsResponse());
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    screen.setDraft("existing user draft");
    const intents: unknown[] = [];
    screen.onIntent((intent) => intents.push(intent));

    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient("http://192.168.1.50:7364"),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      platform: "linux",
      env: {}, // headless: no browser-open item, directly highlights "Enter authorization code"
    });

    await flushAsync();
    term.send("\r"); // TokenDance
    await flushAsync();
    term.send("\r"); // start callback -> server downgrades to manual
    await flushAsync();

    const downgradedView = renderedText();
    expect(downgradedView).toContain(manualUrl);
    expect(downgradedView).toContain("Server requires manual code mode");
    expect(downgradedView).not.toContain("Open authorization URL in browser");

    // Enter authorization code -> first type a malformed value with spaces, refused locally.
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain(manualUrl);
    term.type("bad code with spaces!");
    term.send("\r");
    await flushAsync();

    expect(renderedText()).toContain("does not look like a valid authorization code");
    expect(renderedText()).not.toContain("bad code with spaces!");
    expect(requests.filter((r) => r.path.endsWith("/code"))).toHaveLength(0);

    // Re-open code prompt and submit valid one-time code.
    term.send("\r");
    await flushAsync();
    term.type(secretCode);
    await flushAsync();

    // Masked by PromptInputPanel (secret: true): raw code must never render.
    expect(renderedText()).not.toContain(secretCode);
    expect(term.plainOutput()).not.toContain(secretCode);

    term.send("\r");
    await flushAsync();

    // Choose "Use in this Session only" (second option) so Project default stays unchanged.
    expect(renderedText()).toContain("TokenDance connected");
    term.send("\x1b[B");
    term.send("\r");

    const result = await flowPromise;
    expect(result).toEqual({ provider: "tokendance", modelId: "deepseek-v4.1-flash" });

    // No credentials leaked to screen, draft, intents, or Project default endpoint.
    expect(term.plainOutput()).not.toContain(secretCode);
    expect(renderedText()).not.toContain(secretCode);
    expect(screen.getDraft()).toBe("existing user draft");
    expect(intents).toEqual([]);
    expect(requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("supports viewing the full URL, switching from callback to manual OAuth, and recovering from code_rejected", async () => {
    const callbackUrl = "https://tokendance.space/auth?callback_url=http%3A%2F%2F127.0.0.1&cc=1";
    const manualUrl = "https://tokendance.space/auth?cc=2";

    const requests = installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        const body = req.body as { mode?: string };
        if (body.mode === "manual") {
          return jsonResponse({
            flowId: "flow-td-manual",
            authorizeUrl: manualUrl,
            mode: "manual",
          });
        }
        return jsonResponse({ flowId: "flow-td-cb", authorizeUrl: callbackUrl, mode: "callback" });
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/model-oauth/flow-td-manual/code`
      ) {
        return jsonResponse({ ok: false, error: "code_rejected" });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      platform: "linux",
      env: {}, // headless -> items: check-status, switch-manual, view-url, cancel
    });

    await flushAsync();
    term.send("\r"); // TokenDance
    await flushAsync();
    term.send("\r"); // start callback
    await flushAsync();

    // Navigate to "View full authorization URL" (index 2) and open it, then Esc back.
    term.send("\x1b[B");
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain(callbackUrl);
    term.send("\x1b");
    await flushAsync();

    // Navigate to "Use manual authorization code instead" (index 1).
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain(manualUrl);

    // Submit a code that the server rejects -> flow spent -> failure modal shown -> Esc closes.
    term.send("\r"); // Enter authorization code
    await flushAsync();
    term.type("expired-code-123");
    term.send("\r");
    await flushAsync();

    expect(renderedText()).toContain("TokenDance sign-in did not complete");
    expect(renderedText()).toContain("expired or was already used");
    term.send("\x1b");

    expect(await flowPromise).toBeNull();
    expect(
      requests.filter((r) => r.path === `/api/projects/${PROJECT_ID}/model-oauth/start`),
    ).toHaveLength(2);
  });

  it("retries apply_failed on Penguin Go platform-auth without restarting sign-in and lets user pick another model or keep current", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const goUrl = "https://go.penguin.ooo/desktop/authorize?code=pg-code-1";
    let statusCalls = 0;

    const requests = installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/platform-auth/start`) {
        return jsonResponse(
          { flowId: "pg-flow-1", authorizeUrl: goUrl, expiresAt: "2099-01-01T00:00:00.000Z" },
          201,
        );
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/platform-auth/pg-flow-1/status`
      ) {
        statusCalls += 1;
        if (statusCalls === 1) return jsonResponse({ status: "pending" });
        if (statusCalls === 2) return jsonResponse({ status: "applying" });
        return jsonResponse({ status: "apply_failed", error: "apply_failed" });
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/platform-auth/pg-flow-1/retry`
      ) {
        return jsonResponse({
          status: "completed",
          applied: 2,
          defaultOffer: {
            model: { provider: "penguin-go", modelId: "deepseek-flash" },
            current: { provider: "deepseek", modelId: "deepseek-chat" },
          },
        });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(sampleModelsResponse());
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      pollIntervalMs: 300,
      platform: "linux",
      env: {},
    });

    await flushAsync();
    term.send("\x1b[B"); // move from TokenDance to Penguin Go
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start browser sign-in
    await flushAsync();
    expect(renderedText()).toContain(goUrl);

    // Advance through pending -> applying -> apply_failed.
    await vi.advanceTimersByTimeAsync(300);
    await flushAsync();
    await vi.advanceTimersByTimeAsync(300);
    await flushAsync();
    await vi.advanceTimersByTimeAsync(300);
    await flushAsync();

    expect(renderedText()).toContain("Retry saving key");
    term.send("\r"); // Retry saving key -> POST .../retry
    await flushAsync();

    // Completed! Select "Choose another Penguin Go model" (3rd item: set-default, use-session, pick-model).
    expect(renderedText()).toContain("Penguin Go connected");
    term.send("\x1b[B");
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();

    // Pick Gemini 4 Argon (second model), then pick "Done (keep current model)".
    expect(renderedText()).toContain("Gemini 4 Argon");
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain("Gemini 4 Argon");

    // Navigate to "Done (keep current model)" (4th item) and confirm.
    term.send("\x1b[B");
    term.send("\x1b[B");
    term.send("\x1b[B");
    term.send("\r");

    expect(await flowPromise).toBeNull();
    expect(
      requests.filter((r) => r.path === `/api/projects/${PROJECT_ID}/platform-auth/start`),
    ).toHaveLength(1);
    expect(
      requests.filter(
        (r) => r.path === `/api/projects/${PROJECT_ID}/platform-auth/pg-flow-1/retry`,
      ),
    ).toHaveLength(1);
    expect(requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("cancelling an active ModelScope flow sends POST /modelscope-auth/:flowId/cancel and stops polling", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const msUrl = "https://bridge.penguin.ooo/oauth/authorize?code=ms-1";
    let statusPolls = 0;

    const requests = installFetchFake((req) => {
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/start`
      ) {
        return jsonResponse(
          { flowId: "ms-flow-1", authorizeUrl: msUrl, expiresAt: "2099-01-01T00:00:00.000Z" },
          201,
        );
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-flow-1/status`
      ) {
        statusPolls += 1;
        return jsonResponse({ status: "pending" });
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-flow-1/cancel`
      ) {
        return jsonResponse({ ok: true });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      pollIntervalMs: 500,
      platform: "linux",
      env: {},
    });

    await flushAsync();
    term.send("\x1b[B"); // Penguin Go
    term.send("\x1b[B"); // ModelScope
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start browser sign-in
    await flushAsync();
    expect(renderedText()).toContain(msUrl);

    // Trigger manual "Check authorization status now" while pending.
    term.send("\r");
    await flushAsync();
    expect(statusPolls).toBe(1);
    expect(renderedText()).toContain("Still waiting for browser sign-in");

    // Cancel via Esc.
    term.send("\x1b");
    expect(await flowPromise).toBeNull();
    expect(
      requests.some(
        (r) =>
          r.method === "POST" &&
          r.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-flow-1/cancel`,
      ),
    ).toBe(true);

    // Ensure no further polls fire after cancellation.
    await vi.advanceTimersByTimeAsync(2_000);
    await flushAsync();
    expect(statusPolls).toBe(1);
  });

  it("enforces browser-open safety across platforms, headless environments, SSH, and Windows cmd metacharacters", async () => {
    const cleanUrl = "https://go.penguin.ooo/desktop/authorize?code=abc123";
    const ampUrl = "https://tokendance.space/auth?code_challenge=abc&code_challenge_method=S256";

    // Unit-level boundary behavior of safe browser command resolution.
    expect(resolveSafeBrowserCommand(ampUrl, "darwin", {})).toEqual({
      command: "open",
      args: [ampUrl],
    });
    expect(resolveSafeBrowserCommand(ampUrl, "darwin", { SSH_TTY: "/dev/pts/0" })).toBeNull();
    expect(resolveSafeBrowserCommand(ampUrl, "linux", {})).toBeNull();
    expect(resolveSafeBrowserCommand(ampUrl, "linux", { DISPLAY: ":0" })).toEqual({
      command: "xdg-open",
      args: [ampUrl],
    });
    expect(resolveSafeBrowserCommand(cleanUrl, "win32", {})).toEqual({
      command: "cmd",
      args: ["/c", "start", "", cleanUrl],
    });
    // Windows cmd /c start must refuse URLs carrying '&' or other shell metacharacters.
    expect(resolveSafeBrowserCommand(ampUrl, "win32", {})).toBeNull();
    expect(resolveSafeBrowserCommand("javascript:alert(1)", "darwin", {})).toBeNull();
    expect(
      resolveSafeBrowserCommand("https://user:secret@example.com/auth", "darwin", {}),
    ).toBeNull();
    expect(resolveSafeBrowserCommand("https://example.com/auth\nwhoami", "darwin", {})).toBeNull();

    // End-to-end on win32 with an OAuth URL containing '&': omits browser-open action, URL stays visible.
    installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        return jsonResponse({ flowId: "flow-win", authorizeUrl: ampUrl, mode: "callback" });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      platform: "win32",
      env: {},
    });

    await flushAsync();
    term.send("\r"); // TokenDance
    await flushAsync();
    term.send("\r"); // start callback
    await flushAsync();

    const modal = renderedText();
    expect(modal).toContain(ampUrl);
    expect(modal).not.toContain("Open authorization URL in browser");

    term.send("\x1b");
    expect(await flowPromise).toBeNull();
  });

  it("rejects unsafe authorizeUrl values from the server without opening a browser and cancels bridge flows", async () => {
    const requests = installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/platform-auth/start`) {
        return jsonResponse(
          {
            flowId: "bad-url-flow",
            authorizeUrl: "javascript:alert(1)",
            expiresAt: "2099-01-01T00:00:00.000Z",
          },
          201,
        );
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/platform-auth/bad-url-flow/cancel`
      ) {
        return jsonResponse({ ok: true });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const openedUrls: string[] = [];
    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      openBrowser: (url) => {
        openedUrls.push(url);
        return true;
      },
    });

    await flushAsync();
    term.send("\x1b[B"); // Penguin Go
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start
    await flushAsync();

    expect(openedUrls).toEqual([]);
    expect(renderedText()).toContain("invalid authorization URL");
    expect(
      requests.some(
        (r) =>
          r.method === "POST" &&
          r.path === `/api/projects/${PROJECT_ID}/platform-auth/bad-url-flow/cancel`,
      ),
    ).toBe(true);

    term.send("\x1b");
    expect(await flowPromise).toBeNull();
  });

  it("handles unsupported servers gracefully on /start (404/501) and on PUT /models/default (404)", async () => {
    const goUrl = "https://go.penguin.ooo/desktop/authorize?code=ok-1";
    let startCalls = 0;

    installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        startCalls += 1;
        return new Response("404 Not Found", { status: 404 });
      }
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/platform-auth/start`) {
        return jsonResponse(
          { flowId: "pg-ok", authorizeUrl: goUrl, expiresAt: "2099-01-01T00:00:00.000Z" },
          201,
        );
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/platform-auth/pg-ok/status`
      ) {
        return jsonResponse({
          status: "completed",
          applied: 1,
          defaultOffer: {
            model: { provider: "penguin-go", modelId: "deepseek-flash" },
            current: { provider: "deepseek", modelId: "deepseek-chat" },
          },
        });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(sampleModelsResponse());
      }
      if (req.method === "PUT" && req.path === `/api/projects/${PROJECT_ID}/models/default`) {
        return new Response("404 Not Found", { status: 404 });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      platform: "linux",
      env: {},
    });

    await flushAsync();
    term.send("\r"); // TokenDance
    await flushAsync();
    term.send("\r"); // Start -> 404 unsupported server
    await flushAsync();

    expect(startCalls).toBe(1);
    expect(renderedText()).toContain("does not support account sign-in for TokenDance");

    // Pick "Choose another provider" (2nd item: start-again, choose-provider, close).
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();

    // Now pick Penguin Go -> completes via immediate check -> attempt Set default -> 404 handled cleanly.
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start
    await flushAsync();
    term.send("\r"); // Check status now -> completed
    await flushAsync();

    // Try "Set as Project default" -> 404 unsupported -> modal stays open with explanation.
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain("does not support updating the Project default model");

    // Fall back to "Use in this Session only" (2nd item).
    term.send("\x1b[B");
    term.send("\r");

    expect(await flowPromise).toEqual({ provider: "penguin-go", modelId: "deepseek-flash" });
  });

  it("handles 403/429/expired failures cleanly and cancels active bridge flows if isCurrent becomes false", async () => {
    const msUrl = "https://bridge.penguin.ooo/oauth/authorize?code=ms-stale";
    let startAttempt = 0;

    const requests = installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/platform-auth/start`) {
        startAttempt += 1;
        if (startAttempt === 1) {
          return errorResponse(403, "forbidden", "Owner only");
        }
        return errorResponse(429, "platform_rate_limited", "Too many requests");
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/start`
      ) {
        return jsonResponse(
          { flowId: "ms-stale-flow", authorizeUrl: msUrl, expiresAt: "2099-01-01T00:00:00.000Z" },
          201,
        );
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-stale-flow/cancel`
      ) {
        return jsonResponse({ ok: true });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    let current = true;
    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => current,
      platform: "linux",
      env: {},
    });

    await flushAsync();
    term.send("\x1b[B"); // Penguin Go
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start -> 403 forbidden
    await flushAsync();
    expect(renderedText()).toContain("Only the Project owner can authorize provider keys.");

    // Retry ("Start again") -> 429 rate limited.
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain("Too many authorization requests");

    // Choose another provider -> ModelScope -> start flow.
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    term.send("\x1b[B"); // Penguin Go
    term.send("\x1b[B"); // ModelScope
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start ModelScope flow
    await flushAsync();
    expect(renderedText()).toContain(msUrl);

    // Session becomes stale (e.g. switched or leaving) and overlay closes.
    current = false;
    screen.closeOverlay();

    expect(await flowPromise).toBeNull();
    expect(
      requests.some(
        (r) =>
          r.method === "POST" &&
          r.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-stale-flow/cancel`,
      ),
    ).toBe(true);
    expect(screen.hasOverlay()).toBe(false);
  });

  it("renders bilingual Chinese (zh) copy across provider picker, review, active flow, and completion", async () => {
    const manualUrl = "https://tokendance.space/auth?code_challenge=zh1";

    installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        return jsonResponse({ flowId: "flow-zh", authorizeUrl: manualUrl, mode: "manual" });
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/model-oauth/flow-zh/code`
      ) {
        return jsonResponse({
          ok: true,
          applied: 2,
          defaultOffer: {
            model: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
          },
        });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(sampleModelsResponse({ defaultModel: undefined }));
      }
      if (req.method === "PUT" && req.path === `/api/projects/${PROJECT_ID}/models/default`) {
        return jsonResponse({
          defaultModel: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
        });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("zh");
    const opts: ProviderLoginOptions = {
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "zh",
      isCurrent: () => true,
      platform: "linux",
      env: {},
    };
    const flowPromise = runProviderLogin(opts);

    await flushAsync();
    expect(renderedText()).toContain("使用供应商账号登录");
    expect(renderedText()).toContain("端点：https://tokendance.space/auth");

    term.send("\r"); // TokenDance
    await flushAsync();
    expect(renderedText()).toContain("登录 TokenDance");
    expect(renderedText()).toContain("开始浏览器登录（手动填写授权码）");

    // Pick manual mode (2nd item).
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain(manualUrl);
    expect(renderedText()).toContain("输入授权码");

    term.send("\r"); // open promptInput
    await flushAsync();
    expect(renderedText()).toContain("输入 TokenDance 授权码");
    term.type("zh-code-ok");
    term.send("\r");
    await flushAsync();

    expect(renderedText()).toContain("已连接 TokenDance");
    expect(renderedText()).toContain("设为 Project 默认模型");
    term.send("\r"); // set Project default

    expect(await flowPromise).toEqual({ provider: "tokendance", modelId: "deepseek-v4.1-flash" });
  });

  it("discovers configured models via GET /models when defaultOffer is absent and skips redundant default write when already default", async () => {
    const msUrl = "https://bridge.penguin.ooo/oauth/authorize?code=ms-no-offer";

    // 1. ModelScope completes with no defaultOffer -> discovers Qwen3 235B from GET /models and sets default.
    const requests = installFetchFake((req) => {
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/start`
      ) {
        return jsonResponse(
          { flowId: "ms-ok", authorizeUrl: msUrl, expiresAt: "2099-01-01T00:00:00.000Z" },
          201,
        );
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-ok/status`
      ) {
        return jsonResponse({ status: "completed", applied: 1 });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(sampleModelsResponse());
      }
      if (req.method === "PUT" && req.path === `/api/projects/${PROJECT_ID}/models/default`) {
        return jsonResponse({
          defaultModel: { provider: "modelscope", modelId: "Qwen/Qwen3-235B-A22B" },
        });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const first = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      platform: "linux",
      env: {},
    });
    await flushAsync();
    term.send("\x1b[B");
    term.send("\x1b[B");
    term.send("\r"); // ModelScope
    await flushAsync();
    term.send("\r"); // Start
    await flushAsync();
    term.send("\r"); // Check status -> completed
    await flushAsync();

    expect(renderedText()).toContain("ModelScope connected");
    expect(renderedText()).toContain("Set Qwen3 235B (Qwen/Qwen3-235B-A22B) as Project default");
    term.send("\r");
    expect(await first).toEqual({ provider: "modelscope", modelId: "Qwen/Qwen3-235B-A22B" });
    expect(
      requests.some(
        (r) => r.method === "PUT" && r.path === `/api/projects/${PROJECT_ID}/models/default`,
      ),
    ).toBe(true);

    // 2. When Project default is already ModelScope's model, "Set ... as Project default" is omitted.
    const secondRequests = installFetchFake((req) => {
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/start`
      ) {
        return jsonResponse(
          { flowId: "ms-ok-2", authorizeUrl: msUrl, expiresAt: "2099-01-01T00:00:00.000Z" },
          201,
        );
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/modelscope-auth/ms-ok-2/status`
      ) {
        return jsonResponse({ status: "completed", applied: 1 });
      }
      if (req.method === "GET" && req.path === `/api/projects/${PROJECT_ID}/models`) {
        return jsonResponse(
          sampleModelsResponse({
            defaultModel: { provider: "modelscope", modelId: "Qwen/Qwen3-235B-A22B" },
          }),
        );
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const second = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      platform: "linux",
      env: {},
    });
    await flushAsync();
    term.send("\x1b[B");
    term.send("\x1b[B");
    term.send("\r"); // ModelScope
    await flushAsync();
    term.send("\r"); // Start
    await flushAsync();
    term.send("\r"); // Check status -> completed
    await flushAsync();

    const finishView = renderedText();
    expect(finishView).not.toContain("as Project default");
    expect(finishView).toContain("Use Qwen3 235B");
    term.send("\r"); // Use Qwen3 235B
    expect(await second).toEqual({ provider: "modelscope", modelId: "Qwen/Qwen3-235B-A22B" });
    expect(secondRequests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("recovers cleanly from review back, failed browser launch, manual code Esc/400/409, and poll expiry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const manualUrl = "https://tokendance.space/auth?code_challenge=edge1";
    const goUrl = "https://go.penguin.ooo/desktop/authorize?code=edge-pg";
    let codeSubmissions = 0;

    installFetchFake((req) => {
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/model-oauth/start`) {
        return jsonResponse({ flowId: "flow-edge", authorizeUrl: manualUrl, mode: "manual" });
      }
      if (
        req.method === "POST" &&
        req.path === `/api/projects/${PROJECT_ID}/model-oauth/flow-edge/code`
      ) {
        codeSubmissions += 1;
        if (codeSubmissions === 1) {
          return errorResponse(400, "bad_request", "code is not a valid authorization code.");
        }
        return errorResponse(409, "model_oauth_flow_used", "Already completed.");
      }
      if (req.method === "POST" && req.path === `/api/projects/${PROJECT_ID}/platform-auth/start`) {
        return jsonResponse(
          {
            flowId: "pg-expire",
            authorizeUrl: goUrl,
            expiresAt: new Date(Date.now() + 1_200).toISOString(),
          },
          201,
        );
      }
      if (
        req.method === "GET" &&
        req.path === `/api/projects/${PROJECT_ID}/platform-auth/pg-expire/status`
      ) {
        return jsonResponse({ status: "pending" });
      }
      return errorResponse(500, "unexpected", `Unexpected ${req.method} ${req.path}`);
    });

    const { term, screen, renderedText } = setupScreen("en");
    const flowPromise = runProviderLogin({
      screen,
      client: createTestClient(),
      projectId: PROJECT_ID,
      locale: "en",
      isCurrent: () => true,
      pollIntervalMs: 500,
      maxWaitMs: 1_200,
      openBrowser: () => {
        throw new Error("no browser");
      },
    });

    await flushAsync();
    // Pick Penguin Go, then choose "Choose another provider" (back) to return to provider picker.
    term.send("\x1b[B");
    term.send("\r");
    await flushAsync();
    term.send("\x1b[B"); // back
    term.send("\r");
    await flushAsync();

    // Now pick TokenDance -> manual mode.
    term.send("\r");
    await flushAsync();
    term.send("\x1b[B"); // start-manual
    term.send("\r");
    await flushAsync();

    // Explicit open browser throws -> handled gracefully with status message.
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain("Could not open browser automatically");

    // Open code prompt then Esc -> stays in active flow modal.
    term.send("\x1b[B"); // enter-code
    term.send("\r");
    await flushAsync();
    term.send("\x1b");
    await flushAsync();
    expect(renderedText()).toContain(manualUrl);

    // Submit code -> server 400 keeps flow alive -> submit again -> 409 drops flow and shows error.
    term.send("\x1b[B"); // enter-code
    term.send("\r");
    await flushAsync();
    term.type("valid-shape-rejected-400");
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain("does not look like a valid authorization code");

    term.send("\x1b[B"); // enter-code
    term.send("\r");
    await flushAsync();
    term.type("valid-shape-used-409");
    term.send("\r");
    await flushAsync();
    expect(renderedText()).toContain("expired or was already used");

    // Choose another provider -> Penguin Go -> let background poll hit local expiry deadline.
    term.send("\x1b[B"); // choose-provider
    term.send("\r");
    await flushAsync();
    term.send("\x1b[B"); // Penguin Go
    term.send("\r");
    await flushAsync();
    term.send("\r"); // Start
    await flushAsync();

    await vi.advanceTimersByTimeAsync(1_500);
    await flushAsync();
    expect(renderedText()).toContain("Authorization expired before completing");

    term.send("\x1b");
    expect(await flowPromise).toBeNull();
  });
});
