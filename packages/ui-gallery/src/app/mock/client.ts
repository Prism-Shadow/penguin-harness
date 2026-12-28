/**
 * The Web App's `api/client.ts`, swapped in by the gallery's Vite config: the same exports
 * with the same shapes, answered by the demo store's router instead of `fetch`. The app's
 * endpoint wrappers, its providers and its features import this file without knowing.
 *
 * A request takes a beat (a few ms) before it answers, so the app's loading states render
 * the way they do against a server, and so nothing that relies on "the answer comes later"
 * runs in the wrong order.
 */
import { apiUrl } from "../../../../web/src/lib/server-context";
import { machineForPath } from "../../../../web/src/lib/session-machines";
import { ApiError } from "./errors";
import { answerAsResponse } from "./fetch-shim";
import { installStream } from "./install-stream";
import { router } from "./routes";
import { getStore } from "./store";
import type { Method } from "./router";

export { ApiError };

/** Session-invalidation callback (registered by AuthProvider; not triggered by auth endpoints). */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

function isAuthEndpoint(path: string): boolean {
  return path.startsWith("/api/auth/");
}

export interface ApiFetchOptions {
  method?: Method;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  server?: string | null;
}

export interface ApiFetchMeta {
  serverNowMs: number | null;
}

/** A beat in the browser; none under Node, where the tests walk every endpoint. */
const LATENCY_MS = typeof window === "undefined" ? 0 : 24;

const beat = () => new Promise<void>((resolve) => setTimeout(resolve, LATENCY_MS));

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  return (await apiFetchWithMeta<T>(path, options)).data;
}

export async function apiFetchWithMeta<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<{ data: T } & ApiFetchMeta> {
  const target = "server" in options ? (options.server ?? null) : machineForPath(path);
  let url = apiUrl(path, target);
  if (options.query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += (url.includes("?") ? "&" : "?") + qs;
  }
  await beat();
  let answer;
  try {
    answer = await router.dispatch(getStore(), options.method ?? "GET", url, options.body);
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401 && !isAuthEndpoint(path)) onUnauthorized?.();
      throw error;
    }
    throw new ApiError(500, "internal", error instanceof Error ? error.message : String(error));
  }
  const serverNowMs = Date.now();
  if (answer.kind === "empty") return { data: undefined as T, serverNowMs };
  if (answer.kind === "raw") return { data: answer.body as T, serverNowMs };
  return { data: answer.body as T, serverNowMs };
}

/** The app's `apiUpload`: the router's answer to the POST, which never reads the file. */
export async function apiUpload<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { method: "POST" });
}

/** The server install route, which answers a stream to a page that asks for one. */
const INSTALL_PATH = /^\/api\/projects\/[^/]+\/plugins\/installed$/;

export interface ApiFetchStreamOptions {
  method?: "GET" | "POST";
  body?: unknown;
  signal?: AbortSignal;
  server?: string | null;
}

/**
 * The app's `apiFetchStream`: the router's answer as a Response, its body unread for the caller
 * to stream, and a refusal as the same ApiError the app's client throws.
 */
export async function apiFetchStream(
  path: string,
  options: ApiFetchStreamOptions = {},
): Promise<Response> {
  await beat();
  if (options.signal?.aborted) throw options.signal.reason;
  // An install is the one answer the page reads as it arrives: its stream is scripted.
  if (options.method === "POST" && INSTALL_PATH.test(path)) {
    return installStream(getStore(), options.body);
  }
  const target = "server" in options ? (options.server ?? null) : machineForPath(path);
  const response = await answerAsResponse(
    options.method ?? "GET",
    apiUrl(path, target),
    options.body,
  );
  if (response.ok) return response;
  const { error } = (await response.json()) as { error: { code: string; message: string } };
  if (response.status === 401 && !isAuthEndpoint(path)) onUnauthorized?.();
  throw new ApiError(response.status, error.code, error.message);
}

/**
 * The real client's reading of a Response a caller fetched itself (a file read): the error
 * envelope's code and message, as the router wrote them.
 */
export async function responseFailure(response: Response, _url: string): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  return new ApiError(
    response.status,
    body?.error?.code ?? "http_error",
    body?.error?.message ?? `HTTP ${response.status}`,
  );
}

/**
 * The real client's `fetch`-shaped entry (api/client.ts), for the few callers that read the
 * Response themselves: the same router's answer, handed back as a Response.
 */
export async function apiRequest(url: string, init: { method?: Method } = {}): Promise<Response> {
  try {
    const { data } = await apiFetchWithMeta<unknown>(
      url,
      init.method ? { method: init.method } : {},
    );
    return new Response(data === undefined ? null : JSON.stringify(data), {
      status: data === undefined ? 204 : 200,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return new Response(JSON.stringify({ error: { code: error.code, message: error.message } }), {
      status: error.status,
      headers: { "content-type": "application/json" },
    });
  }
}
