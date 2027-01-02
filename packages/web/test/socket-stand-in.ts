/**
 * The socket, for the node suite: the real module, plus the page's socket a node host lacks.
 *
 * The Web App has one transport for its API calls: apiFetch hands every path that is not the
 * runtime's own to `apiSocket.call()` and nothing fetches beside it (src/api/client.ts), so
 * that a page's requests queue behind one connection instead of each taking one of the
 * browser's six. Off a page there is no socket at all — Node has no WebSocket, and
 * src/api/socket.ts is constructed unavailable without `location` — so without this file every
 * call in every suite would be refused with `network_error`, and no suite could drive the
 * app's real request path.
 *
 * So this module re-exports the real one (`ApiSocket`, `SocketTimeoutError`, the types) and
 * supplies the page's `apiSocket`:
 *
 * - A suite that plays a page — it stubs `WebSocket` with its own scripted one
 *   (test/fake-socket.ts, machines-events-stream.test.ts) — gets the real client, opened on
 *   that, so the frames those tests assert are the frames the product would put on the wire.
 * - Every other suite gets a stand-in whose `call()` carries the request over the global
 *   `fetch` the test stubbed (test/helpers/carry.ts) and answers in the socket's own shape.
 *   Everything above it — apiFetch, apiRequest, the routing to a machine, the error mapping,
 *   the 401 rule — is the product's own.
 *
 * vitest.config.ts points the app's own imports of `src/api/socket` here; a suite may mock
 * this module to reach the transport directly (draft-send.test.ts does, for the streams).
 *
 * Streams on the stand-in are as silent as they are on a page with no socket (those suites
 * drive them through their stores), and the identity calls are no-ops.
 */
export * from "../src/api/socket";
import { ApiSocket } from "../src/api/socket";
import { carryOverTestFetch } from "./helpers/carry";

/** Who the page is signed in as, asked as api/socket.ts asks it. */
async function whoAmI(): Promise<string | null> {
  const res = await globalThis.fetch("/api/me", { credentials: "same-origin" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`/api/me answered ${res.status}`);
  const body = (await res.json()) as { user?: { userId?: string } };
  return body.user?.userId ?? null;
}

/** The stand-in: every call goes over the test's fetch, streams are silent, identity generation tracked. */
let standInUser: string | null | undefined;
let standInGeneration = 0;

export interface ApiSocketOverrides {
  call?: (
    method: string,
    url: string,
    opts?: { headers?: Record<string, string>; body?: unknown },
  ) => ReturnType<typeof carryOverTestFetch>;
  ready?: () => Promise<boolean>;
  isOpen?: () => boolean;
  isUnavailable?: () => boolean;
  stream?: (...args: unknown[]) => { close: () => void };
  identityIs?: (userId: string | null) => void;
  identityChanged?: () => void;
  report?: () => {
    state: "open" | "closed" | "connecting";
    lastFrameAgoMs: number;
    pendingCalls: string[];
    streams: string[];
  };
}

let activeOverrides: ApiSocketOverrides | undefined;

const RESETS_KEY = Symbol.for("web-test-resets");
function registerReset(fn: () => void): void {
  const g = globalThis as Record<symbol, Set<() => void> | undefined>;
  (g[RESETS_KEY] ??= new Set()).add(fn);
}

/**
 * Installs per-test overrides on the stand-in `apiSocket` without `vi.mock()`.
 * Automatically cleared by `test/setup/reset-seams.ts` after each test.
 */
export function overrideApiSocket(overrides: ApiSocketOverrides): void {
  activeOverrides = overrides;
  registerReset(resetApiSocket);
}

/** Clears any active overrides on the stand-in `apiSocket` and resets stand-in identity state. */
export function resetApiSocket(): void {
  activeOverrides = undefined;
  standInUser = undefined;
  standInGeneration = 0;
}

/** Drops the lazily created real `ApiSocket` so scripted WebSocket suites start fresh without `vi.resetModules()`. */
export function resetRealApiSocketForTest(): void {
  realSocket = undefined;
}

const standIn = {
  call: (
    method: string,
    url: string,
    opts?: { headers?: Record<string, string>; body?: unknown },
  ) =>
    activeOverrides?.call
      ? activeOverrides.call(method, url, opts)
      : carryOverTestFetch(method, url, opts ?? {}),
  ready: async (): Promise<boolean> => (activeOverrides?.ready ? activeOverrides.ready() : true),
  isOpen: (): boolean => (activeOverrides?.isOpen ? activeOverrides.isOpen() : true),
  isUnavailable: (): boolean =>
    activeOverrides?.isUnavailable ? activeOverrides.isUnavailable() : false,
  get generation(): number {
    return standInGeneration;
  },
  stream: (...args: unknown[]) =>
    activeOverrides?.stream ? activeOverrides.stream(...args) : { close: () => undefined },
  identityIs: (userId: string | null): void => {
    if (activeOverrides?.identityIs) {
      activeOverrides.identityIs(userId);
      return;
    }
    const settled = standInUser;
    standInUser = userId;
    if (settled !== undefined && settled !== userId) standInGeneration += 1;
  },
  identityChanged: (): void => {
    if (activeOverrides?.identityChanged) {
      activeOverrides.identityChanged();
      return;
    }
    standInUser = undefined;
    standInGeneration += 1;
  },
  report: () =>
    activeOverrides?.report
      ? activeOverrides.report()
      : {
          state: "open" as const,
          lastFrameAgoMs: 0,
          pendingCalls: [] as string[],
          streams: [] as string[],
        },
};

/**
 * The page's socket: routes dynamically to `standIn` whenever `overrideApiSocket(...)` is active
 * or `globalThis.WebSocket.scripted !== true` (so `isolate: false` workers never leak a
 * `FakeSocket` test's `ApiSocket` instance into later files); lazily builds a real `ApiSocket`
 * only while a suite has scripted `WebSocket` (`FakeSocket.scripted === true`) and `location`.
 */
let realSocket: ApiSocket | undefined;
function getActiveSocket() {
  if (activeOverrides !== undefined) return standIn;
  const scripted = (globalThis as { WebSocket?: { scripted?: unknown } }).WebSocket;
  if (scripted?.scripted === true && typeof location !== "undefined") {
    realSocket ??= new ApiSocket(
      () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/socket`,
      whoAmI,
    );
    return realSocket;
  }
  return standIn;
}

export const apiSocket = new Proxy(standIn, {
  get(_target, prop, receiver) {
    const active = getActiveSocket();
    const value = Reflect.get(active, prop, active === standIn ? receiver : active);
    return typeof value === "function" ? value.bind(active) : value;
  },
});
