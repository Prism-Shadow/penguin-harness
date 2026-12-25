/**
 * API client: JSON request/response, unified errors -> ApiError,
 * same-origin cookie auth (credentials: same-origin; CSRF relies on SameSite=Lax + JSON
 * Content-Type, see server README).
 *
 * Two transports of the same API (PRFC-0011): a call is a frame on the page's socket — opened
 * by the call itself when it is not open yet — and the answer is the endpoint's own response,
 * framed. Only the paths the runtime answers over HTTP by contract are fetched. The two are
 * handled by one code path below — status, error body, the 401 rule — so a caller cannot tell
 * which carried its request, and an answer the socket declines to carry (a download: 415
 * `unsupported_transport`) is simply fetched.
 *
 * When the session becomes invalid (server 401, e.g. database rebuilt, cookie expired),
 * notifies AuthProvider to clear the current user, letting the route guard redirect to the
 * login page — instead of each page popping its own "unauthorized" error.
 */
import { sessionKindPath, type ErrorDetails } from "@prismshadow/penguin-server/api";
import { S } from "../lib/strings";
import { apiUrl } from "../lib/server-context";
import { machineForPath } from "../lib/session-machines";
import { SocketTimeoutError, apiSocket, type SocketCallResult } from "./socket";

/**
 * Unified API error: carries the HTTP status code and server error code (server error body
 * {error:{code,message,details?}}), and the body's `details` — the facts a caller acts on beside
 * the code, such as the id a 409 names — when the server sent them.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly details?: ErrorDetails;
  /** Which request failed ({@link onRequestDone}'s words for it); absent on an error no request made. */
  request?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
    details?: ErrorDetails,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.details = details;
  }
}

/** The error body's `details` when it is an object of strings, the shape the server sends; undefined otherwise. */
function detailsOf(raw: unknown): ErrorDetails | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw).filter(([, value]) => typeof value === "string");
  return entries.length > 0 ? (Object.fromEntries(entries) as ErrorDetails) : undefined;
}

/** Session-invalidation callback (registered by AuthProvider; not triggered by 401s from the login/register endpoints themselves). */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

/** 401/409 from auth endpoints themselves are business failures (e.g. wrong password) and must not trigger a global logout. */
function isAuthEndpoint(path: string): boolean {
  return path.startsWith("/api/auth/");
}

/**
 * Paths of this server that never ride the socket (see apiFetchWithMeta): the runtime's own
 * routes — auth, the install-id probe, the hot channel — and those whose answer depends on the
 * kind of session (sessionKindPath), which the socket would only answer 421 for; and
 * `/api/me`, which is where the cookie's own session facts come from.
 */
function httpOnly(path: string): boolean {
  return (
    path === "/api/me" ||
    path === "/api/install" ||
    path.startsWith("/api/hmr/") ||
    isAuthEndpoint(path) ||
    sessionKindPath(path)
  );
}

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON request body (auto-serialized with Content-Type: application/json). */
  body?: unknown;
  /** Query parameters (undefined values are skipped). */
  query?: Record<string, string | number | undefined>;
  /**
   * Which machine answers this call, when the caller knows and the path does not say.
   *
   * Omitted, a Session-scoped path routes itself to the machine that Session lives on (see
   * lib/session-machines.ts) and everything else stays here — the window never moves. Pass
   * `null` to force this server, or an id to send one request through that machine's
   * connection; browsing another machine's directories to pick a workspace on it, or asking
   * a machine for ITS Agents, are the calls that need it.
   */
  server?: string | null;
  /**
   * How long the answer may take over the socket, for a call whose work takes long (a batch
   * delete). Omitted, the socket's own limit holds (socket.ts ANSWER_TIMEOUT_MS).
   */
  answerTimeoutMs?: number;
}

/** Response metadata a caller may need alongside the parsed body. */
export interface ApiFetchMeta {
  /**
   * The server's own clock at the moment it produced the response, read from the HTTP `Date`
   * header; null when absent or unparseable. Lets a caller measure a server-side interval
   * entirely in server time — differencing it against a server-supplied timestamp cancels any
   * client/server clock offset, which a local `Date.now()` cannot do. Whole-second precision
   * (RFC 9110 fixes the header's format), so treat it as ±1s. `Date` is CORS-safelisted, so it
   * is readable cross-origin too.
   */
  serverNowMs: number | null;
  /**
   * The response's `ETag`, or null when it carries none. A Workspace file write answers with the
   * version it wrote there — the precondition the editor's next save of that file carries.
   */
  etag: string | null;
}

/** The request half every call shares: the method, the session cookie, a JSON body when there is one. */
function requestInit(options: {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}): RequestInit {
  return {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers: {
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.headers ?? {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
  };
}

/** The server's error body: `{error: {code, message, details?}}`. */
interface ErrorEnvelope {
  error?: { code?: string; message?: string; details?: unknown };
}

/** The headers a proxy names itself in on an answer it produced: only an HTTP answer can carry one. */
const PROXY_HEADERS = ["via", "proxy-agent", "x-squid-error"];

/**
 * The error for an answer that is not the server's: no JSON came back, so something between the
 * page and the server answered in its place. Every answer the server gives is JSON, its errors
 * included; a web page is a dev server or reverse proxy that did not forward the request, and a
 * gateway status or a proxy's own header is an HTTP proxy that could not reach the server.
 *
 * It reads the facts both transports hand back — the status, the content type, and whether a
 * proxy named itself — so a page a socket carried as text is judged here exactly as one read off
 * a Response is.
 */
function notTheServerAnswer(status: number, contentType: string, proxyNamed: boolean): ApiError {
  const type = contentType.split(";")[0]!.trim();
  const proxied = [502, 503, 504].includes(status) || proxyNamed;
  const message = proxied
    ? S.errors.notTheServer.proxy(status)
    : type === "text/html"
      ? S.errors.notTheServer.page(status)
      : S.errors.notTheServer.other(status, type);
  return new ApiError(status, "not_the_server", message);
}

/** {@link notTheServerAnswer} for an answer read off a Response, whose headers a proxy may have marked. */
function notTheServer(response: Response): ApiError {
  return notTheServerAnswer(
    response.status,
    response.headers.get("content-type") ?? "",
    PROXY_HEADERS.some((name) => response.headers.has(name)),
  );
}

/**
 * The ApiError a non-2xx response stands for: the server's envelope code and message (the
 * generic ones for JSON without them, {@link notTheServer} for a body that is not JSON at all)
 * and its Retry-After. A 401 from this server outside the auth endpoints also signs the window
 * out.
 */
async function failureOf(
  response: Response,
  path: string,
  target: string | null,
): Promise<ApiError> {
  let code = "http_error";
  let message: string = S.common.unknownError;
  let details: ErrorDetails | undefined;
  const text = await response.text().catch(() => "");
  let body: ErrorEnvelope | null;
  try {
    body = JSON.parse(text) as ErrorEnvelope | null;
  } catch {
    // Not the server's answer, so not its verdict on this window's session either: a 401 that
    // something in front of it sent signs nobody out.
    return notTheServer(response);
  }
  if (body?.error?.code) code = body.error.code;
  if (body?.error?.message) message = body.error.message;
  details = detailsOf(body?.error?.details);
  // A 401 from ANOTHER machine is that machine's answer, not this server's: it means we
  // are not signed in over there, which says nothing about the session here. Treating it
  // as a local logout is how clicking a remote host in a picker bounced the window to the
  // login page of a server it was still perfectly signed in to.
  const fromThisServer = target === null;
  if (response.status === 401 && fromThisServer && !isAuthEndpoint(path)) onUnauthorized?.();
  const retryAfter = response.headers.get("retry-after");
  const retryAfterSeconds =
    retryAfter !== null && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined;
  return new ApiError(response.status, code, message, retryAfterSeconds, details);
}

/**
 * The ApiError a non-2xx Response stands for, for a caller that fetched a URL itself (a file read
 * whose headers it needs): read as {@link apiFetch} reads one, the machine it went to taken from
 * the URL's `/server/<id>/` prefix.
 */
export function responseFailure(response: Response, url: string): Promise<ApiError> {
  const path = url.split("?")[0] ?? url;
  const machine = /^\/server\/([^/]+)\//.exec(path);
  return failureOf(response, path, machine === null ? null : decodeURIComponent(machine[1]!));
}

/** Makes an API request; non-2xx responses uniformly throw ApiError; 204/empty body returns undefined. */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  return (await apiFetchWithMeta<T>(path, options)).data;
}

const doneListeners = new Set<(request: string) => void>();

/**
 * Tells `listener` of every request that was answered well, as its method, machine and path: an
 * error that carries the same `request` has been put right by it. Returns how to stop.
 */
export function onRequestDone(listener: (request: string) => void): () => void {
  doneListeners.add(listener);
  return () => void doneListeners.delete(listener);
}

/** {@link apiFetch} plus the response metadata in {@link ApiFetchMeta}; identical in every other respect. */
export async function apiFetchWithMeta<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<{ data: T } & ApiFetchMeta> {
  const machine = "server" in options ? (options.server ?? null) : machineForPath(path);
  const request = `${options.method ?? "GET"} ${machine ?? ""} ${path}`;
  try {
    const answer = await fetchWithMeta<T>(path, options);
    for (const listener of doneListeners) listener(request);
    return answer;
  } catch (err) {
    if (err instanceof ApiError) err.request = request;
    throw err;
  }
}

async function fetchWithMeta<T>(
  path: string,
  options: ApiFetchOptions,
): Promise<{ data: T } & ApiFetchMeta> {
  // Two routing rules, in order: an explicit `server` wins, otherwise a Session-scoped path
  // goes to the machine that Session lives on. Everything else stays here.
  const target = "server" in options ? (options.server ?? null) : machineForPath(path);
  let url = apiUrl(path, target);
  if (options.query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }

  const method = options.method ?? "GET";
  // Over the socket, except what stays on HTTP by design: the auth routes and `/api/me` are
  // the runtime's (the socket answers them 421), and `/api/me` is also where the cookie's own
  // session facts come from — the socket knows only the user.
  const wantsSocket = target !== null || !httpOnly(path);
  let answer: Answer | null;
  if (wantsSocket) {
    // Every path but the runtime's own goes on the socket, and no `isOpen()` test stands in
    // front of it: a call made while the socket is down waits in api/socket.ts for the next
    // handshake (call()) instead of opening a fetch beside it. That matters past the obvious:
    // each such fetch is one of the browser's six connections to this origin, so a page that
    // fell back per call queued on its own fallbacks — the stall a reconnecting socket left
    // behind. What the call awaits is the answer, as before; nothing here waits on a handshake
    // of its own.
    answer = await callOverSocket(method, url, options, target);
    // What the socket does not carry still goes by fetch: a download it declines (415), a
    // route it answers 421 for, and a read the server never answered — callOverSocket's own
    // retry rule, for a frame that was sent on a live socket that then went quiet.
    if (answer === null || answer.status === 415 || answer.status === 421)
      answer = await callOverHttp(method, url, options.body);
  } else {
    answer = await callOverHttp(method, url, options.body);
  }

  if (answer.status < 200 || answer.status >= 300) {
    let code = "http_error";
    let message: string = S.common.unknownError;
    const body = answer.body as {
      error?: { code?: string; message?: string; details?: unknown };
    } | null;
    if (body !== null && typeof body === "object") {
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    }
    // A 401 from ANOTHER machine is that machine's answer, not this server's: it means we
    // are not signed in over there, which says nothing about the session here. Treating it
    // as a local logout is how clicking a remote host in a picker bounced the window to the
    // login page of a server it was still perfectly signed in to.
    const fromThisServer = target === null;
    if (answer.status === 401 && fromThisServer && !isAuthEndpoint(path)) {
      apiSocket.identityChanged();
      onUnauthorized?.();
    }
    throw new ApiError(
      answer.status,
      code,
      message,
      answer.retryAfterSeconds,
      detailsOf(body?.error?.details),
    );
  }

  // What passes through here tells the socket who the page is: a `/api/me` answer names the
  // user, a sign-in or sign-out changes it. The socket never has to be told by anyone else.
  if (target === null) {
    if (path === "/api/me") {
      apiSocket.identityIs((answer.body as { user?: { userId?: string } })?.user?.userId ?? null);
    } else if (isAuthEndpoint(path)) {
      apiSocket.identityChanged();
    }
  }

  const headerDate = Date.parse(answer.date ?? "");
  const serverNowMs = Number.isFinite(headerDate) ? headerDate : null;
  return {
    data: (answer.status === 204 ? undefined : answer.body) as T,
    serverNowMs,
    etag: answer.etag,
  };
}

/**
 * What either transport reduces a response to: the status, the parsed body (null when empty),
 * and the three headers a caller reads — `Date` (the server's clock), `Retry-After` (how long
 * a refusal asks it to wait) and `ETag` (the version a Workspace file write produced).
 */
interface Answer {
  status: number;
  body: unknown;
  date: string | null;
  retryAfterSeconds: number | undefined;
  etag: string | null;
}

/** `Retry-After` as whole seconds, when it is given in that form. */
const retryAfterOf = (value: string | null | undefined): number | undefined =>
  value != null && /^\d+$/.test(value) ? Number(value) : undefined;

/**
 * Whether an unanswered read is asked again over HTTP. Not when it was for a MACHINE and the
 * socket kept carrying frames while it waited: the hub forwards both transports through the
 * same route and the same held connection to that machine, so the HTTP copy waits on exactly
 * what the socket call waited on — and a page asks a machine about every Agent at once, so
 * each such copy is one more browser connection held open on a silent machine (the sessions
 * list's two dozen of them exhausted the browser: ERR_INSUFFICIENT_RESOURCES). A quiet socket
 * is the transport's own failure, and HTTP is the way around it.
 */
function retriesOverHttp(err: SocketTimeoutError, method: string, onMachine: boolean): boolean {
  return isReadMethod(method) && !(onMachine && err.socketLive);
}

/** The socket transport; null when the socket dropped before answering (the caller then fetches). */
async function callOverSocket(
  method: string,
  url: string,
  { body, answerTimeoutMs }: Pick<ApiFetchOptions, "body" | "answerTimeoutMs">,
  target: string | null,
): Promise<Answer | null> {
  let res: SocketCallResult;
  try {
    res = await apiSocket.call(method, url, {
      ...(body !== undefined ? { body } : {}),
      ...(answerTimeoutMs !== undefined ? { answerTimeoutMs } : {}),
    });
  } catch (err) {
    // A read the server never answered (socket.ts ANSWER_TIMEOUT_MS, warned about there) is
    // asked again over HTTP: nothing was changed by asking, and a page waiting on it would
    // otherwise wait for good — unless it is a machine's read on a live socket, which HTTP
    // would only ask again of the same silent machine (retriesOverHttp). A write is not
    // repeated — it may have landed.
    if (err instanceof SocketTimeoutError) {
      if (retriesOverHttp(err, method, target !== null)) return null;
      const code = isReadMethod(method) ? "machine_no_answer" : "network_error";
      throw new ApiError(0, code, S.errors.noAnswer);
    }
    // For other failures, only a closed or unavailable socket permits local read fallback.
    // A call refused on identity change or session revocation must not be reissued over HTTP.
    if (err instanceof Error) {
      if (err.message === "host_upgrade_required") {
        throw new ApiError(
          0,
          "host_upgrade_required",
          "API socket requires a host upgrade; update the Desktop app or server",
        );
      }
      if (err.message === "identity_changed" || err.message === "session_revoked") {
        throw new ApiError(0, err.message, S.errors.networkError);
      }
      if (err.message === "socket_closed" && target === null && isReadMethod(method)) return null;
    }
    throw new ApiError(0, "network_error", S.errors.networkError);
  }
  // The socket frames a `text/*` answer as its text (server/src/socket/serve.ts answerOnce), so
  // a page — or whatever else in front of a machine answered — arrives here as a string body
  // instead of as a Response the HTTP path would have read itself. The one rule (see
  // notTheServerAnswer) judges it: the type names a page, and a gateway status names a proxy.
  // What a socket answer cannot show is a proxy's own header — only content-type, retry-after
  // and etag come back with it — so proxying rests on the status alone here, 502/503/504 (the
  // HTTP side still reads the header). A JSON-labelled body keeps its own reading, the one
  // answerOnce gives it: parsed when it parses, carried as its raw text when it does not.
  const contentType = res.headers["content-type"] ?? "";
  if (typeof res.body === "string" && !contentType.includes("json")) {
    throw notTheServerAnswer(res.status, contentType, false);
  }
  return {
    status: res.status,
    body: res.body ?? null,
    date: res.headers.date ?? null,
    retryAfterSeconds: retryAfterOf(res.headers["retry-after"]),
    etag: res.headers.etag ?? null,
  };
}

const isReadMethod = (method: string): boolean => method === "GET" || method === "HEAD";

async function callOverHttp(method: string, url: string, body: unknown): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      ...(body !== undefined
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    });
  } catch {
    throw new ApiError(0, "network_error", S.errors.networkError);
  }
  const date = response.headers.get("date");
  const retryAfterSeconds = retryAfterOf(response.headers.get("retry-after"));
  const etag = response.headers.get("etag");
  if (response.status === 204) return { status: 204, body: null, date, retryAfterSeconds, etag };
  const text = await response.text();
  if (!text) {
    if (!response.ok) throw notTheServer(response);
    return { status: response.status, body: undefined, date, retryAfterSeconds, etag };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw notTheServer(response);
  }
  return { status: response.status, body: parsed, date, retryAfterSeconds, etag };
}

/**
 * POSTs a file as the request body itself to `server` (null: this one). The socket carries JSON
 * only, so this goes over HTTP; the answer and every refusal read as {@link apiFetch}'s do.
 */
export async function apiUpload<T>(path: string, file: Blob, server: string | null): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path, server), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
  } catch {
    throw new ApiError(0, "network_error", S.errors.networkError);
  }
  if (!response.ok) throw await failureOf(response, path, server);
  return (await response.json()) as T;
}

/**
 * `fetch`, for the few callers that read the Response themselves (a status they act on, a
 * body they parse): the same request over the socket — opened here when it is not open yet —
 * handed back as a Response. Only the socket's own answers are carried — JSON or empty
 * bodies, no request body; anything else stays a plain fetch. Same-origin credentials, as
 * every API call here.
 */
export async function apiRequest(url: string, init: { method?: string } = {}): Promise<Response> {
  const path = url.split("?")[0] ?? url;
  const local = !url.startsWith("/server/");
  // The same socket-first rule as apiFetchWithMeta (see there), and the same refusal when
  // there is no socket to be had — api/socket.ts rejects that call, and a rejected call reads
  // as the network error the fetch below never got to raise.
  if (!(local && httpOnly(path))) {
    try {
      const res = await apiSocket.call(init.method ?? "GET", url);
      if (res.status !== 415 && res.status !== 421) {
        const empty = res.body === null || res.status === 204 || res.status === 304;
        return new Response(empty ? null : JSON.stringify(res.body), {
          status: res.status,
          headers: { "content-type": "application/json", ...res.headers },
        });
      }
    } catch (err) {
      // An unanswered read goes over HTTP under callOverSocket's rule; anything else is a lost connection.
      const retry =
        err instanceof SocketTimeoutError && retriesOverHttp(err, init.method ?? "GET", !local);
      if (!retry) {
        throw new TypeError("network error"); // what fetch throws when the connection is lost
      }
    }
  }
  return fetch(url, { ...init, credentials: "same-origin" });
}

export interface ApiFetchStreamOptions {
  method?: "GET" | "POST";
  /** JSON request body (auto-serialized with Content-Type: application/json). */
  body?: unknown;
  /** Aborting it closes the connection; the call then rejects with the abort's reason. */
  signal?: AbortSignal;
  /** Which machine answers, as on {@link ApiFetchOptions.server}. */
  server?: string | null;
  /** Extra request headers (merged beside the JSON body's Content-Type). */
  headers?: Record<string, string>;
}

/**
 * {@link apiFetch} for an answer read as it arrives (a `text/event-stream`): the same URL and
 * routing, cookie, JSON body and non-2xx → ApiError mapping, but a 2xx response is handed back
 * with its body unread. A failed connection is the `network_error` ApiError, except when
 * `signal` was aborted: that rejects as `fetch` raised it, so the caller can tell a stop from a
 * failure.
 */
export async function apiFetchStream(
  path: string,
  options: ApiFetchStreamOptions = {},
): Promise<Response> {
  const target = "server" in options ? (options.server ?? null) : machineForPath(path);
  let response: Response;
  try {
    response = await fetch(apiUrl(path, target), requestInit(options));
  } catch (err) {
    if (options.signal?.aborted) throw err;
    throw new ApiError(0, "network_error", S.errors.networkError);
  }
  if (!response.ok) throw await failureOf(response, path, target);
  return response;
}
