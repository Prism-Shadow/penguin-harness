/**
 * `@prismshadow/penguin-web-plugin/testing` — a stand-in host for a plugin web half's own tests,
 * which cannot import the Web App (the app depends on the plugin). It hands the face working
 * abilities without a browser or a server behind them:
 *
 * - `apiFetch` sends the request through the global `fetch` (stub it, as the app's tests do) as
 *   JSON, and throws `ApiError` with the server's `{ error: { code, message } }` on a failure;
 * - a failure's words are the plugin's own error text for its code (its string tables'
 *   `apiErrors`), else the server's message; toasts, Settings requests and dock openings are
 *   recorded rather than shown;
 * - the dock has no tab on screen and the conversation scope is the placeholder `~none`; a tone
 *   map names the tone (`tone-danger`), which is enough to tell tones apart;
 * - a date prints as the ISO text it was handed, a byte count as its number of bytes, and a cost
 *   as `$` and its number of dollars;
 * - a download is recorded and answered with the id `download-<n>`, but nothing moves: the list
 *   has no row for it (`useDownload` answers null), so a test that follows one passes its own.
 *
 * Anything else a test needs differently it passes in `overrides`. Calling it again replaces the
 * previous stand-in.
 */
import {
  provideWebHost,
  type ApiErrorShape,
  type ApiFetchOptions,
  type DownloadRequest,
  type Tone,
  type WebHost,
} from "./bridge";
import type {
  CommandContext,
  CommandDescriptor,
  CommandOutcome,
  CommandRegistration,
} from "./slots";
import { contributedErrorText } from "./strings";

/** What the stand-in was asked to do that has no screen to show it on. */
export interface TestHostRecord {
  /** Each failure toast's words, in order. */
  toasts: string[];
  /** Each Settings page asked for (undefined: the first page). */
  settings: Array<string | undefined>;
  /** Each dock panel opened, by kind. */
  panels: string[];
  /** Each download asked for, in order. */
  downloads: DownloadRequest[];
}

class TestApiError extends Error implements ApiErrorShape {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly details?: Readonly<Record<string, string>>;
  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
    details?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
    if (details !== undefined) this.details = details;
  }
}

const tones = (): Readonly<Record<Tone, string>> => ({
  busy: "tone-busy",
  attention: "tone-attention",
  success: "tone-success",
  link: "tone-link",
  danger: "tone-danger",
  muted: "tone-muted",
});

async function fetchJson<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const query = Object.entries(options.query ?? {}).flatMap(([key, value]) =>
    value === undefined ? [] : [[key, String(value)]],
  );
  const url = query.length > 0 ? `${path}?${new URLSearchParams(query).toString()}` : path;
  const res = await fetch(url, {
    method: options.method ?? "GET",
    ...(options.body !== undefined
      ? { headers: { "content-type": "application/json" }, body: JSON.stringify(options.body) }
      : {}),
  });
  const text = await res.text();
  const body: unknown = text === "" ? undefined : JSON.parse(text);
  if (!res.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | undefined)?.error;
    throw new TestApiError(res.status, error?.code ?? "internal", error?.message ?? res.statusText);
  }
  return body as T;
}

/** Hands the face a stand-in host; answers what it records. */
export function provideTestHost(overrides: Partial<WebHost> = {}): TestHostRecord {
  const commandHandlers = new Map<string, CommandRegistration[]>();
  const record: TestHostRecord = { toasts: [], settings: [], panels: [], downloads: [] };
  const apiErrorText = (err: unknown): string =>
    err instanceof TestApiError
      ? (contributedErrorText(err.code) ?? err.message)
      : err instanceof Error
        ? err.message
        : String(err);
  const failureOf: WebHost["failureOf"] = (err, ctx) => ({
    text: ctx?.text ?? apiErrorText(err),
    report: null,
  });
  provideWebHost({
    ApiError: TestApiError,
    apiFetch: fetchJson,
    apiErrorText,
    failureOf,
    failureNode: (err, ctx) => failureOf(err, ctx).text,
    toastApiError: (err, ctx) => record.toasts.push(failureOf(err, ctx).text),
    requestSettings: (request) => record.settings.push(request?.section),
    executeCommand: async <I = unknown, O = unknown>(
      id: string,
      input?: I,
      ctx: CommandContext = {},
    ): Promise<CommandOutcome<O>> => {
      const list = commandHandlers.get(id);
      if (!list) return { status: "unavailable" };
      for (let i = list.length - 1; i >= 0; i--) {
        const entry = list[i]!;
        if (entry.when && !entry.when()) continue;
        const result = await entry.run(input, ctx);
        if (
          typeof result === "object" &&
          result !== null &&
          "status" in result &&
          (result as { status: unknown }).status === "declined"
        ) {
          continue;
        }
        if (
          typeof result === "object" &&
          result !== null &&
          "status" in result &&
          typeof (result as { status: unknown }).status === "string"
        ) {
          return result as CommandOutcome<O>;
        }
        return result === undefined
          ? { status: "handled" }
          : { status: "handled", output: result as O };
      }
      return { status: "unavailable" };
    },
    registerCommand: <I = unknown, O = unknown>(
      id: string,
      registration: CommandRegistration<I, O>,
    ) => {
      const list = commandHandlers.get(id) ?? [];
      const stored = registration as CommandRegistration;
      list.push(stored);
      commandHandlers.set(id, list);
      return () => {
        const index = list.indexOf(stored);
        if (index >= 0) list.splice(index, 1);
      };
    },
    canExecuteCommand: (id) =>
      commandHandlers.get(id)?.some((entry) => (entry.when ? entry.when() : true)) ?? false,
    listCommands: (): readonly CommandDescriptor[] =>
      [...commandHandlers.entries()]
        .filter(([, list]) => list.length > 0)
        .map(([id, list]) => ({
          ...list[list.length - 1]!.descriptor,
          id,
          origin: "local" as const,
        })),
    navigate: () => undefined,
    openPanel: (kind) => record.panels.push(kind),
    isTabShown: () => false,
    currentDockScope: () => "~none",
    isOpenPageDrag: () => false,
    formatDateTime: (iso) => iso,
    formatRelativeShort: (iso) => iso,
    formatRelativeLong: (iso) => iso,
    formatBytes: (bytes) => `${bytes}B`,
    useFormatMoney: () => (usd) => `$${usd}`,
    subscribeUserEvents: () => () => undefined,
    startDownload: async (request) => `download-${record.downloads.push(request)}`,
    useDownload: () => null,
    retryDownload: async () => undefined,
    revealDownload: () => undefined,
    toneInk: tones(),
    toneSurface: tones(),
    toneDot: tones(),
    ...overrides,
  });
  return record;
}
