/**
 * The host abilities a plugin's web half calls, and the one door through which the Web App hands
 * them over.
 *
 * Nothing here is implemented: the Web App calls `provideWebHost` with its own functions before
 * it boots its module tree (packages/web/src/web-app/plugin-host.ts), and every function below forwards
 * to the one it was given. That is what keeps the dependency one-way — a plugin imports this
 * package, the Web App imports this package and the plugin — and it is also what keeps a
 * plugin's requests on the Web App's own transport: `apiFetch` here is the Web App's `apiFetch`,
 * so the test socket stand-in and the gallery's network swap catch a plugin's calls exactly as
 * they catch the app's.
 *
 * `ApiError` and the three tone maps are live bindings, reassigned when the host is provided:
 * read them where they are used (`err instanceof ApiError`, `toneInk.busy`), never copy them
 * into a constant at load time. Calling a forwarding function, or reading a tone, before the host
 * is provided throws, naming what is missing; before then nothing is an `ApiError`. A plugin's
 * own tests hand over a stand-in from `@prismshadow/penguin-web-plugin/testing`.
 */
import type { ReactNode, RefObject } from "react";
import type { Failure, ReportMask } from "@prismshadow/penguin-ui";

/** A status tone, chosen by meaning (the Web App's lib/tone.ts holds what each one means). */
export type Tone = "busy" | "attention" | "success" | "link" | "danger" | "muted";

/** One event on the user channel (`/api/events`), or a connected machine's wrapped in `machine_event`. */
export interface UserChannelEvent {
  readonly type: string;
  readonly event?: { readonly type: string };
}

/** The dock a panel's tab lands in. */
export type DockPosition = "right" | "bottom";

/** What one API call sends: the Web App's `ApiFetchOptions`. */
export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON request body. */
  body?: unknown;
  /** Query parameters; undefined values are skipped. */
  query?: Record<string, string | number | undefined>;
  /** The machine that answers: omitted routes by the path, `null` forces this server. */
  server?: string | null;
}

/** An API failure as the Web App's client throws it: the HTTP status and the server's code. */
export interface ApiErrorShape extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly details?: Readonly<Record<string, string>>;
}

export interface ApiErrorClass {
  new (
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
    details?: Record<string, string>,
  ): ApiErrorShape;
}

/** How a failure is worded and reported (the Web App's lib/failure.tsx). */
export interface FailureContext {
  /** The model a missing credential is about. */
  modelId?: string;
  /** The surface's own words, in place of the code's text. */
  text?: string;
  /** What happened, for the report. */
  what?: string;
  /** Paths to keep out of the report. */
  privatePaths?: readonly string[];
  /** What else to mask in the report. */
  mask?: ReportMask;
}

/** What a surface asks the app's downloader for. */
export interface DownloadRequest {
  /** The URL as the app built it: relative, on this server. */
  url: string;
  /** The file's name as far as the caller knows it; the server's `Content-Disposition` wins. */
  name: string;
}

/** Where a download stands, as the app's download list has it. */
export type DownloadState = "waiting" | "running" | "done" | "failed" | "cancelled" | "interrupted";

/**
 * One download in the app's list, as the surface that started it shows it in place: the same row
 * the download panel draws, never a second record of it.
 */
export interface DownloadView {
  readonly name: string;
  readonly state: DownloadState;
  readonly received: number;
  /** The whole size; null while the server has not said. */
  readonly total: number | null;
  /** Why it stopped short, in the language on screen; null unless it failed. */
  readonly failure: string | null;
  /** The landed file can be shown in the system's file manager (the desktop app's only). */
  readonly revealable: boolean;
}

/** A new conversation, written and not sent. */
export interface ChatDraftRequest {
  text: string;
  /** The Agent it opens on: one of this server's, in the current Project. Absent: the reader's current one. */
  agentId?: string;
  /** Skills chosen in the composer. */
  skills?: string[];
  /** The plugins whose composer mode is on, by name; every other one is off. */
  composerModes?: string[];
}

/** The Project on screen, and what the viewer is in it. */
export interface CurrentProject {
  readonly projectId: string;
  readonly role: "owner" | "member";
}

/** Where a small panel stands in the page's bottom-right corner, as fixed offsets in px. */
export interface PageCorner {
  readonly right: number;
  readonly bottom: number;
  /** The most room there is for it. */
  readonly maxWidth: number;
  readonly maxHeight: number;
  /** Whether it stands there without covering the page's content; false asks it to fold. */
  readonly fits: boolean;
}

/** What the Web App hands over. */
export interface WebHost {
  ApiError: ApiErrorClass;
  apiFetch<T>(path: string, options?: ApiFetchOptions): Promise<T>;
  apiErrorText(err: unknown, ctx?: { modelId?: string }): string;
  failureOf(err: unknown, ctx?: FailureContext): Failure;
  failureNode(err: unknown, ctx?: FailureContext): ReactNode;
  toastApiError(err: unknown, ctx?: FailureContext): void;
  /** Opens the Settings dialog, on `section` when the viewer may open it. */
  requestSettings(request?: { section?: string }): void;
  /** Navigates the Web App's router to `to`. */
  navigate(to: string): void;
  /**
   * Opens a new conversation with the message written, for the reader to send. What they had typed
   * and not sent is kept as a draft of its own.
   */
  openChat(request: ChatDraftRequest): void;
  /**
   * Opens the current Project's model setup at the step it is at: connecting a provider or adding a
   * key, or choosing the default models once a key is there.
   */
  openModelSetup(): void;
  /** A hook: the Project on screen; null while there is none. */
  useCurrentProject(): CurrentProject | null;
  /**
   * A hook: where the panel in `ref` stands in the page's bottom-right corner, clear of the
   * composer with its notices, a call waiting for approval, the progress cards, the downloads and
   * the docks, and, while it fits, of the page's own content. Followed as the page changes; null
   * while there is no corner to stand in (an app's window in front, a dock in full screen).
   * `minHeight` (rem) is the least height the panel works in with its body scrolling
   * (`CornerWindow`'s); without it the panel asks for its whole height. One panel at a time: two
   * would share the place.
   */
  usePageCorner(
    ref: RefObject<HTMLElement | null>,
    options?: { minHeight?: number },
  ): PageCorner | null;
  openPanel(kind: string, position?: DockPosition, fallback?: DockPosition): void;
  /** Whether that panel's tab is the shown one in an open dock. */
  isTabShown(kind: string): boolean;
  /** The conversation the docks belong to now. */
  currentDockScope(): string;
  /** Whether a drag carries one of the app's open pages, which only the app's own surfaces take. */
  isOpenPageDrag(data: Pick<DataTransfer, "types"> | null | undefined): boolean;
  formatDateTime(iso: string): string;
  /** How long ago `iso` was, in the language on screen, in a row's few characters ("3d"). */
  formatRelativeShort(iso: string): string;
  /** The same in words, as a sentence says it ("3 days ago"). */
  formatRelativeLong(iso: string): string;
  /** A byte count in the app's units ("4.9GB"). */
  formatBytes(bytes: number): string;
  /**
   * A hook: the app's money formatter for a cost stored in USD, in the currency the viewer chose
   * (`$1.50`, or `¥10.50` at the app's fixed rate). A change of currency re-renders the caller.
   */
  useFormatMoney(): (usd: number) => string;
  /** Calls `listener` with every event on this server's user channel (`/api/events`) until the returned function is called. */
  subscribeUserEvents(listener: (event: UserChannelEvent) => void): () => void;
  /**
   * Downloads one file through the app's one downloader, listed in its download panel. Call it
   * from the click itself (the save dialog needs the gesture). Resolves to the download's id once
   * it is listed, or to null when the save dialog was dismissed and nothing is downloaded.
   */
  startDownload(request: DownloadRequest): Promise<string | null>;
  /** A hook: that download, re-rendering the caller as it moves; null for no id or once it is removed. */
  useDownload(id: string | null): DownloadView | null;
  /** The download panel's Retry for that download. */
  retryDownload(id: string): Promise<void>;
  /** The download panel's Show in folder for that download (the desktop app's only). */
  revealDownload(id: string): void;
  toneInk: Readonly<Record<Tone, string>>;
  toneSurface: Readonly<Record<Tone, string>>;
  toneDot: Readonly<Record<Tone, string>>;
}

let host: WebHost | null = null;

const unprovided = (name: string): Error =>
  new Error(
    `@prismshadow/penguin-web-plugin: ${name} was used before the Web App provided its host (packages/web/src/web-app/plugin-host.ts)`,
  );

function need<K extends keyof WebHost>(name: K): WebHost[K] {
  if (host === null) throw unprovided(name);
  return host[name];
}

/** Stands in until the host is provided; nothing is ever an instance of it. */
class UnprovidedApiError extends Error implements ApiErrorShape {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A tone map that throws on every read until the host's replaces it. */
function unprovidedTones(name: string): Readonly<Record<Tone, string>> {
  return new Proxy({} as Record<Tone, string>, {
    get: (_target, key) => {
      if (typeof key === "symbol") return undefined;
      throw unprovided(name);
    },
  });
}

export type ApiError = ApiErrorShape;
export let ApiError: ApiErrorClass = UnprovidedApiError;
export let toneInk: Readonly<Record<Tone, string>> = unprovidedTones("toneInk");
export let toneSurface: Readonly<Record<Tone, string>> = unprovidedTones("toneSurface");
export let toneDot: Readonly<Record<Tone, string>> = unprovidedTones("toneDot");

/** The Web App's side: hands its implementations over. Called once, before the module tree boots. */
export function provideWebHost(next: WebHost): void {
  host = next;
  ApiError = next.ApiError;
  toneInk = next.toneInk;
  toneSurface = next.toneSurface;
  toneDot = next.toneDot;
}

export function apiFetch<T>(path: string, options?: ApiFetchOptions): Promise<T> {
  return need("apiFetch")<T>(path, options);
}

export function apiErrorText(err: unknown, ctx?: { modelId?: string }): string {
  return need("apiErrorText")(err, ctx);
}

export function failureOf(err: unknown, ctx?: FailureContext): Failure {
  return need("failureOf")(err, ctx);
}

export function failureNode(err: unknown, ctx?: FailureContext): ReactNode {
  return need("failureNode")(err, ctx);
}

export function toastApiError(err: unknown, ctx?: FailureContext): void {
  need("toastApiError")(err, ctx);
}

export function requestSettings(request?: { section?: string }): void {
  need("requestSettings")(request);
}

export function navigate(to: string): void {
  need("navigate")(to);
}

export function openChat(request: ChatDraftRequest): void {
  need("openChat")(request);
}

export function openModelSetup(): void {
  need("openModelSetup")();
}

export function useCurrentProject(): CurrentProject | null {
  return need("useCurrentProject")();
}

export function usePageCorner(
  ref: RefObject<HTMLElement | null>,
  options?: { minHeight?: number },
): PageCorner | null {
  return need("usePageCorner")(ref, options);
}

export function openPanel(kind: string, position?: DockPosition, fallback?: DockPosition): void {
  need("openPanel")(kind, position, fallback);
}

export function isTabShown(kind: string): boolean {
  return need("isTabShown")(kind);
}

export function currentDockScope(): string {
  return need("currentDockScope")();
}

export function isOpenPageDrag(data: Pick<DataTransfer, "types"> | null | undefined): boolean {
  return need("isOpenPageDrag")(data);
}

export function formatDateTime(iso: string): string {
  return need("formatDateTime")(iso);
}

export function formatRelativeShort(iso: string): string {
  return need("formatRelativeShort")(iso);
}

export function formatRelativeLong(iso: string): string {
  return need("formatRelativeLong")(iso);
}

export function formatBytes(bytes: number): string {
  return need("formatBytes")(bytes);
}

export function useFormatMoney(): (usd: number) => string {
  return need("useFormatMoney")();
}

export function subscribeUserEvents(listener: (event: UserChannelEvent) => void): () => void {
  return need("subscribeUserEvents")(listener);
}

export function startDownload(request: DownloadRequest): Promise<string | null> {
  return need("startDownload")(request);
}

export function useDownload(id: string | null): DownloadView | null {
  return need("useDownload")(id);
}

export function retryDownload(id: string): Promise<void> {
  return need("retryDownload")(id);
}

export function revealDownload(id: string): void {
  need("revealDownload")(id);
}
