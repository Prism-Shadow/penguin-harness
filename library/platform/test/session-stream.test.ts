import { describe, expect, it } from "vitest";
import { SessionStreams } from "../src/session-stream.js";

describe("SessionStreams", () => {
  it("numbers events per session, replays buffered deltas, and misses on stale epoch or evicted seq", () => {
    const streams = new SessionStreams({ maxBufferCount: 2 });
    const e1 = streams.publish("s1", { n: 1 });
    const e2 = streams.publish("s1", { n: 2 });
    const e3 = streams.publish("s1", { n: 3 });

    expect(streams.cursor("s1")).toBe(e3.id);
    expect(streams.replayAfter("s1", e1.id)).toEqual({ hit: true, events: [e2, e3] });
    expect(streams.replayAfter("s1", "deadbeef-1")).toEqual({ hit: false, events: [] });

    streams.publish("s1", { n: 4 });
    expect(streams.replayAfter("s1", e1.id)).toEqual({ hit: false, events: [] });
    expect(streams.replayAfter("s1", e2.id).hit).toBe(true);
  });

  it("publishIfActive skips cold sessions and publishes to warm ones", () => {
    const streams = new SessionStreams();
    expect(
      streams.publishIfActive("cold", { type: "credentials_updated" }, "server_event"),
    ).toBeUndefined();
    expect(streams.has("cold")).toBe(false);

    const seen: string[] = [];
    const off = streams.subscribe("warm", (evt) => seen.push(evt.data));
    expect(
      streams.publishIfActive("warm", { type: "credentials_updated" }, "server_event"),
    ).toBeDefined();
    expect(seen).toHaveLength(1);
    off();
  });

  it("reclaims idle streams and co-owned StreamImages while skipping active or subscribed ones", () => {
    const active = new Set<string>(["busy"]);
    const streams = new SessionStreams({ idleMs: 1_000 });

    streams.streamImagesOf("idle");
    streams.streamImagesOf("busy");
    const off = streams.subscribe("sub", () => {});
    streams.streamImagesOf("sub");

    streams.sweep((id) => active.has(id), Date.now() + 5_000);
    expect(streams.heldStreamImages("idle")).toBeUndefined();
    expect(streams.heldStreamImages("busy")).toBeDefined();
    expect(streams.heldStreamImages("sub")).toBeDefined();

    off();
    streams.evict("busy");
    expect(streams.heldStreamImages("busy")).toBeUndefined();
  });
});
