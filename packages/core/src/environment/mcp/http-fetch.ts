/**
 * The fetch behind an MCP server's HTTP transports. It adds the entry's headers to requests to
 * the server itself and to nothing else, reports a refused credential, and bounds what one
 * answer may bring.
 */
import { extractWWWAuthenticateParams } from "@modelcontextprotocol/client";
import type { FetchLike } from "@modelcontextprotocol/client";
import { userAgent } from "../../internal/version.js";
import type { McpAuthChallenge } from "./auth.js";

/** Largest single message a server may send, over HTTP as over stdio. */
export const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

export interface ServerFetchOptions {
  /** The server's address: the entry's headers go to its origin, and to nobody else (see {@link sameServer}). */
  url: string;
  headers?: Record<string, string>;
  onChallenge?: (challenge: McpAuthChallenge) => void;
  /** A message passed {@link MAX_MESSAGE_BYTES}; its response body has been cut off. */
  onOversize?: (error: Error) => void;
}

export function serverFetch(options: ServerFetchOptions): FetchLike {
  const server = new URL(options.url);
  return async (url, init) => {
    const headers = new Headers(init?.headers);
    if (sameServer(server, new URL(url))) {
      for (const [key, value] of Object.entries(options.headers ?? {})) {
        if (!headers.has(key)) headers.set(key, value);
      }
    }
    if (!headers.has("user-agent")) headers.set("user-agent", userAgent());
    const response = await fetch(url, { ...init, headers });
    const challenge = challengeOf(response);
    if (challenge) options.onChallenge?.(challenge);
    const answer = bounded(response, options.onOversize);
    const token = /^Bearer (.+)$/i.exec(headers.get("authorization") ?? "")?.[1];
    if (token !== undefined) sentTokens.set(answer, token);
    return answer;
  };
}

const sentTokens = new WeakMap<Response, string>();

/** The bearer token of the request that `response` answers. */
export function tokenOf(response: Response): string | undefined {
  return sentTokens.get(response);
}

/**
 * The server's own origin, or the https one of the same host with both at their default ports:
 * where a server at an http address sends its clients on to, and the SDK follows.
 */
function sameServer(server: URL, target: URL): boolean {
  if (target.origin === server.origin) return true;
  const upgraded = server.protocol === "http:" && target.protocol === "https:";
  return (
    upgraded && target.hostname === server.hostname && server.port === "" && target.port === ""
  );
}

/** What `response` says about the credential, when it refuses one. */
export function challengeOf(response: Response): McpAuthChallenge | null {
  const { status } = response;
  if (status !== 401 && status !== 403) return null;
  const { scope, error, errorDescription, resourceMetadataUrl } =
    extractWWWAuthenticateParams(response);
  // A plain 403 is a refusal of the request, not of the credential.
  if (status === 403 && error !== "insufficient_scope") return null;
  return {
    status,
    ...(scope !== undefined ? { scope } : {}),
    ...(resourceMetadataUrl !== undefined ? { resourceMetadataUrl: resourceMetadataUrl.href } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(errorDescription !== undefined ? { errorDescription } : {}),
  };
}

/**
 * `response` with its body cut off at a message over the limit. An event stream may run for as
 * long as the Session: there the count starts again at each blank line, which ends an event.
 */
function bounded(response: Response, onOversize?: (error: Error) => void): Response {
  if (response.body === null) return response;
  const events = response.headers.get("content-type")?.includes("text/event-stream") === true;
  let size = 0;
  let line = 0; // Bytes in the current line, carriage returns left out.
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.length;
        if (events) {
          for (let start = 0; start < chunk.length;) {
            const end = chunk.indexOf(10, start);
            const stop = end === -1 ? chunk.length : end;
            line += stop - start - (stop > start && chunk[stop - 1] === 13 ? 1 : 0);
            if (end === -1) break;
            if (line === 0) size = chunk.length - end - 1;
            line = 0;
            start = end + 1;
          }
        }
        if (size > MAX_MESSAGE_BYTES) {
          const error = new Error(
            `the server sent a message over ${MAX_MESSAGE_BYTES / 1024 / 1024} MiB`,
          );
          onOversize?.(error);
          controller.error(error);
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
