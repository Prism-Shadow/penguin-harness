export type TerminalTarget = string | number | null;

export function terminalApiUrl(path: string, target?: TerminalTarget): string {
  if (target == null || !path.startsWith("/api")) return path;
  return `/server/${encodeURIComponent(String(target))}${path}`;
}

/**
 * Every terminal round-trip goes through here. Local calls omit `server` (or pass `null`);
 * remote calls pass the server-authoritative `scopeId` (or explicit `machineId` on pinned URLs)
 * and the hub resolves `/server/<scopeId>/api/…` against SQLite WAL `ScopeNodes`.
 */
async function request(
  path: string,
  init?: RequestInit,
  server?: TerminalTarget,
): Promise<Response> {
  return fetch(terminalApiUrl(path, server), {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
}

/**
 * A failure the user can act on: the method, the path and the server's own words, for the log
 * and the problem report. A bare "Server did not return a terminal" was the opposite — it hid a
 * 404 (a server without the terminal API, e.g. an older build the desktop shell attached to)
 * behind wording that suggested the terminal itself failed to start. What a person reads is
 * said from `code` and `serverMessage` (terminal-failure.ts), never from the path or the body.
 */
export class HttpStatusError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The server's error code, when its body carried one. */
    readonly code?: string,
    /** The server's own sentence for it, when its body carried one. */
    readonly serverMessage?: string,
  ) {
    super(message);
    this.name = "HttpStatusError";
  }
}

/** The code and sentence of an error body: `{ error: { code, message } }`, or the two bare. */
function errorBody(body: string): { code?: string; message?: string } {
  try {
    const parsed = JSON.parse(body) as { error?: unknown; code?: unknown; message?: unknown };
    const error = (
      parsed.error !== null && typeof parsed.error === "object" ? parsed.error : parsed
    ) as { code?: unknown; message?: unknown };
    return {
      ...(typeof error.code === "string" ? { code: error.code } : {}),
      ...(typeof error.message === "string" ? { message: error.message } : {}),
    };
  } catch {
    return {};
  }
}

function httpError(
  path: string,
  init: RequestInit | undefined,
  res: Response,
  body: string,
): HttpStatusError {
  const method = init?.method ?? "GET";
  const detail = body.trim() === "" ? res.statusText : body.trim();
  const { code, message } = errorBody(body);
  return new HttpStatusError(
    res.status,
    `${method} ${path} → ${res.status} ${detail}`,
    code,
    message,
  );
}

/** Any non-ok status is an error, 404 included — use probeJson where absence is expected. */
export async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  server?: TerminalTarget,
): Promise<T> {
  const res = await request(path, init, server);
  if (!res.ok) throw httpError(path, init, res, await res.text());
  return (await res.json()) as T;
}

/** Existence probe: 404 means "not there" and answers null; every other failure throws. */
export async function probeJson<T>(
  path: string,
  init?: RequestInit,
  server?: TerminalTarget,
): Promise<T | null> {
  const res = await request(path, init, server);
  if (res.status === 404) return null;
  if (!res.ok) throw httpError(path, init, res, await res.text());
  return (await res.json()) as T;
}
