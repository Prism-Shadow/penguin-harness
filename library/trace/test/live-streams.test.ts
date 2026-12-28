/**
 * Ending the streams a revoked session left open — the registry layer that knows which
 * streams belong to which user. The non-renewing session check stays in the auth library's
 * `session-is-live.test.ts`, and the SSE heartbeat that puts the two together stays in the
 * server suite's `live-streams.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { LiveStreamRegistry } from "../src/history-stream.js";

describe("live stream registry", () => {
  it("holds a user's streams and ends them all at once", () => {
    const registry = new LiveStreamRegistry();
    const ended: string[] = [];
    registry.add("alice", () => ended.push("alice-1"));
    registry.add("alice", () => ended.push("alice-2"));

    expect(registry.countFor("alice")).toBe(2);
    expect(registry.endForUser("alice")).toBe(2);
    expect(ended).toEqual(["alice-1", "alice-2"]);
  });

  it("leaves another user's streams alone", () => {
    const registry = new LiveStreamRegistry();
    let bobEnded = false;
    registry.add("alice", () => undefined);
    registry.add("bob", () => {
      bobEnded = true;
    });

    registry.endForUser("alice");
    expect(bobEnded).toBe(false);
    expect(registry.countFor("bob")).toBe(1);
  });

  it("a released stream is no longer ended, and releasing twice is harmless", () => {
    const registry = new LiveStreamRegistry();
    let ended = 0;
    const release = registry.add("alice", () => {
      ended += 1;
    });

    release();
    release();
    expect(registry.countFor("alice")).toBe(0);
    expect(registry.endForUser("alice")).toBe(0);
    expect(ended).toBe(0);
  });

  it("a stream that releases itself while the registry is ending it is still counted once", () => {
    const registry = new LiveStreamRegistry();
    let ended = 0;
    // What the SSE endpoint does: the call that ends the connection leads to the release.
    const release: () => void = registry.add("alice", () => {
      ended += 1;
      release();
    });

    expect(registry.endForUser("alice")).toBe(1);
    expect(ended).toBe(1);
    expect(registry.countFor("alice")).toBe(0);
  });

  it("a user nobody is streaming for is a no-op", () => {
    const registry = new LiveStreamRegistry();
    expect(registry.endForUser("nobody")).toBe(0);
    expect(registry.countFor("nobody")).toBe(0);
  });
});
