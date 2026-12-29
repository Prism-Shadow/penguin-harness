/**
 * The API socket across the two kinds of swap. A re-assembly (a plugin change) replaces the
 * inner App under the platform shell: the socket is the shell's, its calls resolve the App
 * of the moment, so it stays open and its next call enters the new App; a call that arrives
 * while one App is down and the next is starting waits for it, for a time: a plugin that awaits
 * such a call as it starts gets the refusal, and the switch ends. A push replaces the
 * shell itself: the sockets are handed to the successor as one registry handle, which
 * closes them (1012) once it is up, and the browser's client comes back to it. Left open
 * across a push, a socket kept dispatching into the replaced shell — local routes still
 * answered, every call through a machine hung without a word.
 * Given an API socket reference with no callable revocation check, attachment closes it
 * with an upgrade message and serves no API calls.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { ApiSocketRef } from "@prismshadow/penguin-library-terminal/socket-ref";
import { SWITCH_WAIT_MS } from "../src/hmr/platform.js";
import { createTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** The little of `ws` the socket protocol touches, with the frames and the close recorded. */
function fakeSocket() {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const socket = {
    OPEN: 1,
    readyState: 1,
    bufferedAmount: 0,
    closed: null as { code: number; reason: string } | null,
    sent: [] as Record<string, unknown>[],
    on(event: string, fn: (...args: unknown[]) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn]);
      return socket;
    },
    once(event: string, fn: (...args: unknown[]) => void) {
      return socket.on(event, fn);
    },
    send(data: string) {
      socket.sent.push(JSON.parse(data) as Record<string, unknown>);
    },
    ping() {},
    terminate() {},
    close(code: number, reason: string) {
      socket.closed = { code, reason };
      socket.readyState = 3;
      for (const fn of handlers.get("close") ?? []) fn(code, reason);
    },
    /** The browser's frame, as the server's `message` listener receives it. */
    call(id: number, path: string) {
      const data = Buffer.from(JSON.stringify({ id, call: { method: "GET", path } }));
      for (const fn of handlers.get("message") ?? []) fn(data, false);
    },
  };
  return socket;
}

const REF: ApiSocketRef = { apiSocket: true, ownerUserId: "admin", sessionIsLive: () => true };
const URL_ = new URL("http://localhost:7364/api/socket");

describe("the API socket across a swap", () => {
  let t: TestApp;
  afterEach(async () => {
    vi.restoreAllMocks();
    await t.cleanup();
  });

  it.each([
    { name: "missing", fields: {} },
    { name: "not callable", fields: { sessionIsLive: true } },
  ])("refuses an API reference when sessionIsLive is $name", async ({ fields }) => {
    t = await createTestApp();
    const platform = await t.deps.hmr.ensure();
    const ws = fakeSocket();
    const ref = { apiSocket: true, ownerUserId: "admin", ...fields };
    platform.api.attachStream(
      ws as unknown as WebSocket,
      ref as unknown as ApiSocketRef,
      URL_,
      () => undefined,
    );

    expect(ws.closed).toMatchObject({
      code: 4026,
      reason: expect.stringContaining("host upgrade"),
    });
    ws.call(1, "/api/projects");
    expect(ws.sent).toEqual([]);
  });

  it("stays open through a re-assembly, and its next call enters the re-assembled App", async () => {
    t = await createTestApp();
    const platform = await t.deps.hmr.ensure();
    const ws = fakeSocket();
    platform.api.attachStream(ws as unknown as WebSocket, REF, URL_, () => undefined);
    ws.call(1, "/api/projects");
    await waitFor(() => ws.sent.some((f) => f.id === 1));
    expect(ws.sent.find((f) => f.id === 1)?.status).toBe(200);

    const before = platform.api.business();
    const ok = await t.reload();
    expect(ok).toBe(true);
    expect(platform.api.business()).not.toBe(before);
    expect(ws.closed).toBeNull();
    ws.call(2, "/api/projects");
    await waitFor(() => ws.sent.some((f) => f.id === 2));
    expect(ws.sent.find((f) => f.id === 2)?.status).toBe(200);
  });

  it("answers the calls that arrive while the App is re-assembled from the new App", async () => {
    t = await createTestApp();
    const platform = await t.deps.hmr.ensure();
    const ws = fakeSocket();
    platform.api.attachStream(ws as unknown as WebSocket, REF, URL_, () => undefined);
    let done = false;
    const reload = t.reload().finally(() => (done = true));
    // One every few milliseconds, so that some arrive between the two Apps.
    let calls = 0;
    while (!done) {
      ws.call(++calls, "/api/projects");
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(await reload).toBe(true);
    await waitFor(() => ws.sent.length === calls);
    expect(ws.sent.filter((f) => f.status !== 200)).toEqual([]);
  });

  it("refuses a call that the switch itself waits for, and the switch ends", async () => {
    const ws = fakeSocket();
    let calls: (() => Promise<void>) | undefined;
    const plugins = new PluginHost();
    plugins.use({
      specifier: "calls-as-it-starts",
      modules: [
        {
          manifest: parseManifest({
            name: "calls-as-it-starts",
            requires: {},
            provides: {},
            children: [],
          }),
          async create() {
            await calls?.();
            return { api: {} };
          },
        },
      ],
      replaces: [],
    });
    t = await createTestApp({ plugins });
    const platform = await t.deps.hmr.ensure();
    platform.api.attachStream(ws as unknown as WebSocket, REF, URL_, () => undefined);
    // The limit is waited out in a moment; every other timer runs as it is set.
    const real = setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) =>
      real(fn, ms === SWITCH_WAIT_MS ? 20 : ms)) as typeof setTimeout);
    calls = async () => {
      ws.call(1, "/api/projects");
      await waitFor(() => ws.sent.length > 0);
    };
    expect(await t.reload()).toBe(true);
    expect(ws.sent[0]?.status).toBe(500);
    ws.call(2, "/api/projects");
    await waitFor(() => ws.sent.length > 1);
    expect(ws.sent[1]?.status).toBe(200);
  });

  it("is handed to the successor as a registry handle that closes it with 1012", async () => {
    t = await createTestApp();
    const platform = await t.deps.hmr.ensure();
    const ws = fakeSocket();
    platform.api.attachStream(ws as unknown as WebSocket, REF, URL_, () => undefined);
    const handle = t.deps.hmr.resources.claim<{ close(): void }>("apiSockets:open");
    expect(handle).toBeDefined();
    handle!.close();
    expect(ws.closed).toEqual({ code: 1012, reason: "the harness was updated; reconnect" });
    // A closed socket is off the shell's list: closing again touches nothing.
    handle!.close();
  });
});
