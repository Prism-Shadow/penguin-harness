/**
 * Ending the streams a revoked session left open — the third layer: the SSE heartbeat that
 * puts the registry and the session check together, the catch-all for anything that drops
 * session rows without telling the registry. It runs over this server's own SSE endpoint
 * plumbing (http/sse.ts over the runtime channel), which is server-owned; the first two
 * layers, the registry and the non-renewing session check, are covered by the auth domain
 * library's own live-streams.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { LiveStreamRegistry } from "@prismshadow/penguin-library-auth/live-streams";
import { SessionStreams } from "@prismshadow/penguin-library-platform/session-manager";
import { sseEndpoint } from "../src/http/sse.js";

/** The heartbeat period the SSE endpoint runs on (http/sse.ts). */
const HEARTBEAT_MS = 20_000;

describe("the SSE heartbeat re-checks its own session", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** An SSE route over a bare session stream; `live` stands in for the session row behind the connection. */
  function streamingApp(session: { live: boolean }, registry: LiveStreamRegistry) {
    const app = new Hono();
    const streams = new SessionStreams();
    app.get("/stream", (c) =>
      sseEndpoint(
        c,
        {
          subscribe: (listener) => streams.subscribe("s-live", listener),
          replayAfter: (id) => streams.replayAfter("s-live", id),
        },
        {
          initialEvents: [{ type: "hello" }],
          revocation: {
            userId: "alice",
            streams: registry,
            sessionIsLive: () => session.live,
          },
        },
      ),
    );
    return app;
  }

  it("a session that is still there gets a ping and keeps the stream", async () => {
    // Only the interval: the stream's own plumbing runs on promises, and faking those
    // would stall the reads below.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const registry = new LiveStreamRegistry();
    const session = { live: true };
    const res = await streamingApp(session, registry).request("/stream");
    const reader = res.body!.getReader();
    await reader.read(); // hello: the connection is established and registered
    await reader.read(); // the ping every stream opens with

    vi.advanceTimersByTime(HEARTBEAT_MS);
    const beat = await reader.read();
    expect(beat.done).toBe(false);
    expect(new TextDecoder().decode(beat.value)).toContain("event: ping");
    expect(registry.countFor("alice")).toBe(1);
    await reader.cancel();
  });

  it("a session that was revoked ends the stream on the next beat, and releases it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const registry = new LiveStreamRegistry();
    const session = { live: true };
    const res = await streamingApp(session, registry).request("/stream");
    const reader = res.body!.getReader();
    await reader.read(); // hello
    await reader.read(); // the opening ping
    expect(registry.countFor("alice")).toBe(1);

    // Whatever dropped the rows did not tell the registry — the beat is what notices.
    session.live = false;
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect((await reader.read()).done).toBe(true);
    expect(registry.countFor("alice")).toBe(0);
  });
});
