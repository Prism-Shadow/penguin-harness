/**
 * Images on the Web App's stream go as links (stream-images.ts).
 *
 * Scenarios:
 * - Given a user image published on a Session's channel, when the stream writes it, then the
 *   record carries a link naming the stream's Session, and the link answers the same bytes.
 * - Given a tool output or a streamed tool output with images, the same holds for each referable
 *   image; an SVG, an http(s) address or an empty slot stays as it was.
 * - A record without images and a named server event are written exactly as published, and the
 *   channel's buffer keeps every record inline for every other reader.
 * - Given more images than the table holds, the oldest goes and leaves a hint naming the record's
 *   own Session (a subagent's, through its origin) and timestamp; a streamed fragment's image
 *   leaves none, and the hints themselves are bounded.
 * - Given a buffered record whose image went since it was first written, a replay links it again,
 *   and that link answers from the table.
 */
import { describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { Channel } from "../src/runtime/channel.js";
import type { ChannelEvent } from "../src/runtime/channel.js";
import {
  StreamImages,
  heldStreamImages,
  streamImageDigest,
  streamImagesOf,
} from "../src/runtime/stream-images.js";

const SID = "s-stream";

/** A PNG data URL whose payload is `fill` repeated (distinct fills, distinct images). */
function png(fill: string, length = 64): string {
  return `data:image/png;base64,${Buffer.from(fill.repeat(length)).toString("base64")}`;
}

function userImage(url: string, extra: Partial<AmspRecord> = {}): AmspRecord {
  return {
    timestamp: "2026-12-14T10:00:00.000Z",
    type: "model_msg",
    payload: { type: "image_url", role: "user", image_url: url },
    ...extra,
  } as AmspRecord;
}

function toolOutput(images: unknown[], partial = false, timestamp = "2026-12-14T10:00:01.000Z") {
  return {
    timestamp,
    type: "model_msg",
    payload: {
      type: partial ? "partial_tool_call_output" : "tool_call_output",
      role: "tool",
      tool_call_id: "call-1",
      output: "shot",
      images,
    },
  } as unknown as AmspRecord;
}

/** What the stream of `SID` writes for one published record, parsed. */
function written(channel: Channel, record: AmspRecord): { evt: ChannelEvent; out: AmspRecord } {
  const evt = channel.publish(record);
  return { evt, out: JSON.parse(streamImagesOf(channel).linkedData(evt, SID)) as AmspRecord };
}

/** The digest a written link names. */
function digestOf(link: unknown): string {
  const m = /^\/api\/sessions\/s-stream\/stream-image\/([0-9a-f]{64})$/.exec(String(link));
  expect(m, `not a stream link: ${String(link)}`).not.toBeNull();
  return m![1]!;
}

describe("stream image links", () => {
  it("writes a user image as a link to the stream's Session that answers the same bytes", () => {
    const channel = new Channel();
    const url = png("a");
    const { out } = written(channel, userImage(url));

    const link = (out.payload as { image_url: string }).image_url;
    const found = heldStreamImages(channel)!.lookup(digestOf(link));
    expect(found).toEqual({
      kind: "image",
      mime: "image/png",
      bytes: Buffer.from(url.slice(url.indexOf(",") + 1), "base64"),
    });
    expect(digestOf(link)).toBe(streamImageDigest(url));
  });

  it("links each referable image of a tool output and of its streamed fragment, and only those", () => {
    const channel = new Channel();
    const shot = png("s");
    const svg = `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`;
    const web = "https://example.com/cat.png";

    for (const partial of [true, false]) {
      const { out } = written(channel, toolOutput([shot, svg, web, ""], partial));
      const images = (out.payload as { images: unknown[] }).images;
      expect(heldStreamImages(channel)!.lookup(digestOf(images[0]))?.kind).toBe("image");
      expect(images.slice(1)).toEqual([svg, web, ""]);
      expect((out.payload as { output: string }).output).toBe("shot");
    }
  });

  it("writes a record without images and a server event exactly as published", () => {
    const channel = new Channel();
    const text = channel.publish({
      timestamp: "2026-12-14T10:00:00.000Z",
      type: "model_msg",
      payload: { type: "text", role: "user", text: "see data:image/png;base64,AAAA" },
    });
    const server = channel.publish({ type: "task_state", state: "running" }, "server_event");

    expect(streamImagesOf(channel).linkedData(text, SID)).toBe(text.data);
    expect(streamImagesOf(channel).linkedData(server, SID)).toBe(server.data);
  });

  it("keeps the buffered record inline for every other reader of the channel", () => {
    const channel = new Channel();
    const url = png("b");
    const { evt } = written(channel, userImage(url));
    const [replayed] = channel.replayAfter(`${channel.epoch}-0`).events;

    expect(replayed).toBe(evt);
    expect(
      (JSON.parse(replayed!.data) as { payload: { image_url: string } }).payload.image_url,
    ).toBe(url);
  });

  it("lets the oldest image go past the budget, leaving a hint to the record's own Session", () => {
    const first = png("1");
    const images = new StreamImages({ chars: first.length * 2, hints: 10 });
    const fromChild = userImage(first, {
      timestamp: "2026-12-14T09:00:00.000Z",
      origin: ["child-a", "child-b"],
    });
    const firstLink = (images.link(fromChild, SID).payload as { image_url: string }).image_url;
    images.link(userImage(png("2")), SID);
    images.link(userImage(png("3")), SID);

    expect(images.lookup(digestOf(firstLink))).toEqual({
      kind: "hint",
      hint: { sessionId: "child-b", timestamp: "2026-12-14T09:00:00.000Z" },
    });
  });

  it("leaves no hint for an image only a streamed fragment carried", () => {
    const shot = png("p");
    const images = new StreamImages({ chars: shot.length * 2, hints: 10 });
    const out = images.link(toolOutput([shot], true), SID);
    images.link(userImage(png("x")), SID);
    images.link(userImage(png("y")), SID);

    expect(images.lookup(digestOf((out.payload as { images: string[] }).images[0]))).toBeNull();
  });

  it("names the complete output's record once it follows the fragment with the same image", () => {
    const shot = png("q");
    const images = new StreamImages({ chars: shot.length * 2, hints: 10 });
    images.link(toolOutput([shot], true), SID);
    const out = images.link(toolOutput([shot], false, "2026-12-14T10:00:02.000Z"), SID);
    images.link(userImage(png("x")), SID);
    images.link(userImage(png("y")), SID);

    expect(images.lookup(digestOf((out.payload as { images: string[] }).images[0]))).toEqual({
      kind: "hint",
      hint: { sessionId: SID, timestamp: "2026-12-14T10:00:02.000Z" },
    });
  });

  it("keeps only the newest hints", () => {
    const one = png("0");
    const images = new StreamImages({ chars: one.length, hints: 2 });
    const links = ["0", "1", "2", "3", "4"].map(
      (fill, i) =>
        (
          images.link(userImage(png(fill), { timestamp: `2026-12-14T10:00:0${i}.000Z` }), SID)
            .payload as { image_url: string }
        ).image_url,
    );

    // "4" is held; "2" and "3" are the two newest hints; "0" and "1" are gone for good.
    expect(links.map((l) => images.lookup(digestOf(l))?.kind ?? null)).toEqual([
      null,
      null,
      "hint",
      "hint",
      "image",
    ]);
  });

  it("links a replayed record again once its image has gone, and the new link answers", () => {
    const url = png("r");
    const channel = new Channel();
    const images = new StreamImages({ chars: url.length * 2, hints: 10 });
    const evt = channel.publish(userImage(url));
    const before = images.linkedData(evt, SID);
    images.link(userImage(png("x")), SID);
    images.link(userImage(png("y")), SID);

    const again = images.linkedData(evt, SID);
    expect(again).toBe(before);
    const link = (JSON.parse(again) as { payload: { image_url: string } }).payload.image_url;
    expect(images.lookup(digestOf(link))?.kind).toBe("image");
  });

  it("answers nothing for a digest it never linked", () => {
    expect(new StreamImages().lookup("0".repeat(64))).toBeNull();
  });
});
