/**
 * A Workspace file downloaded (`files/content?download=1`): streamed from disk over a real HTTP
 * socket, by byte range, and through the same-origin proxy to a machine.
 *
 * - Given a file past the 50 MB whole-read cap — sparse, and past 2 GiB, which a whole read could
 *   not even hold in one buffer — a download answers 200 with the file's length and starts
 *   streaming at once; the inline read of the same file is still refused with 413.
 * - Given `Range: bytes=a-b`, `bytes=a-` (a retry resuming) or a suffix `bytes=-n`, the answer is
 *   206 with `Content-Range`, `Content-Length` and only those bytes; a range past the end is 416
 *   with `bytes *\/size`; several ranges, or a malformed one, are ignored and the whole file
 *   comes back as 200.
 * - Given a `.json` file and a caller that accepts brotli, the download is not compressed: its
 *   length and its ranges describe the bytes that cross.
 * - Given a machine's file reached through the proxy, a range request comes back 206 with the
 *   machine's `Content-Range`, `Content-Length` and bytes.
 *
 * And a video or audio file played inline (no `download=1`), as a player asks for it:
 * - Given a video past the whole-read cap, the inline answer streams it under its real type,
 *   inline, with its length and `Accept-Ranges`; a seek's range comes back 206 with only those
 *   bytes, inline still.
 * - Given an audio file reached through the proxy, a seek's range comes back 206 inline.
 * - Given a text file, the inline answer is still the whole read: no ranges, the range ignored.
 *
 * The app is served on a port once (as a machine's server would be), and every case reads one
 * directory of its own through the directory-addressed route, as the admin.
 */
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SERVER_PROXY_PREFIX, machinesProxy } from "@prismshadow/penguin-library-machine/proxy";
import { createTestApp, loginAdmin, makeTempRoot } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const MACHINE = "QS7J4YVgSovi-Z2c";
/** Past the 50 MB whole-read cap, which a video often is. */
const LONG_VIDEO = 80 * 1024 * 1024;
/** Past `fs.readFile`'s 2 GiB ceiling: a route that buffered the file could not answer at all. */
const HUGE = 2 ** 31 + 64 * 1024;

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

let app: TestApp;
let server: ReturnType<typeof serve>;
let port = 0;
let cookie = "";
let dir = "";

beforeAll(async () => {
  app = await createTestApp();
  port = await new Promise<number>((resolve) => {
    server = serve({ fetch: app.app.fetch, port: 0, hostname: "127.0.0.1" }, (info) =>
      resolve((info as AddressInfo).port),
    );
  });
  cookie = (await loginAdmin(app.app)).cookie;
  dir = await makeTempRoot();
  await fs.writeFile(path.join(dir, "digits.txt"), "0123456789");
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await app.cleanup();
});

/** The route's path for a file of `dir`. */
const contentPath = (name: string, download = true) =>
  `/api/projects/default_project/workspace-files/content?workspace=${encodeURIComponent(dir)}` +
  `&path=${encodeURIComponent(name)}${download ? "&download=1" : ""}`;

/**
 * GETs `apiPath` over the socket. `firstChunkOnly` stops after the first piece of body and drops
 * the connection, as a cancelled download does.
 */
function get(
  apiPath: string,
  headers: Record<string, string> = {},
  firstChunkOnly = false,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: apiPath,
        headers: { host: `localhost:${port}`, cookie, ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          if (firstChunkOnly) {
            req.destroy();
            done();
          }
        });
        res.on("end", done);
      },
    );
    req.on("error", (err) => {
      if (!firstChunkOnly) reject(err);
    });
    req.end();
  });
}

describe("a Workspace file download", () => {
  it("streams a file past the read cap — past what one buffer can hold — while the inline read is still refused", async () => {
    const file = path.join(dir, "dump.bin");
    const handle = await fs.open(file, "w");
    try {
      await handle.write(Buffer.from("HEAD"), 0, 4, 0);
      await handle.truncate(HUGE);
    } finally {
      await handle.close();
    }

    const download = await get(contentPath("dump.bin"), {}, true);
    expect(download.status).toBe(200);
    expect(download.headers["content-length"]).toBe(String(HUGE));
    expect(download.headers["accept-ranges"]).toBe("bytes");
    expect(download.headers["content-disposition"]).toContain("attachment");
    expect(download.body.subarray(0, 4).toString()).toBe("HEAD");

    // The last bytes, as a resumed download would ask for them.
    const tail = await get(contentPath("dump.bin"), { range: "bytes=-16" });
    expect(tail.status).toBe(206);
    expect(tail.headers["content-range"]).toBe(`bytes ${HUGE - 16}-${HUGE - 1}/${HUGE}`);
    expect(tail.body.equals(Buffer.alloc(16))).toBe(true);

    const inline = await get(contentPath("dump.bin", false));
    expect(inline.status).toBe(413);
    expect(JSON.parse(inline.body.toString()).error.code).toBe("file_too_large");
  });

  it("answers a byte range with 206 and only those bytes, and resumes from an offset", async () => {
    const middle = await get(contentPath("digits.txt"), { range: "bytes=2-4" });
    expect(middle.status).toBe(206);
    expect(middle.headers["content-range"]).toBe("bytes 2-4/10");
    expect(middle.headers["content-length"]).toBe("3");
    expect(middle.body.toString()).toBe("234");

    const resumed = await get(contentPath("digits.txt"), { range: "bytes=7-" });
    expect(resumed.status).toBe(206);
    expect(resumed.headers["content-range"]).toBe("bytes 7-9/10");
    expect(resumed.body.toString()).toBe("789");

    // An end past the file is cut to it.
    const clipped = await get(contentPath("digits.txt"), { range: "bytes=8-99" });
    expect(clipped.headers["content-range"]).toBe("bytes 8-9/10");
    expect(clipped.body.toString()).toBe("89");

    const suffix = await get(contentPath("digits.txt"), { range: "bytes=-3" });
    expect(suffix.status).toBe(206);
    expect(suffix.body.toString()).toBe("789");
  });

  it("refuses a range past the end with 416 and the file's size, and sends nothing of it", async () => {
    const past = await get(contentPath("digits.txt"), { range: "bytes=10-" });
    expect(past.status).toBe(416);
    expect(past.headers["content-range"]).toBe("bytes */10");
    expect(JSON.parse(past.body.toString()).error.code).toBe("range_not_satisfiable");
  });

  it("ignores several ranges or a malformed one and sends the whole file", async () => {
    for (const range of ["bytes=0-1,4-5", "bytes=5-2", "items=0-3", "bytes=-"]) {
      const whole = await get(contentPath("digits.txt"), { range });
      expect(whole.status).toBe(200);
      expect(whole.headers["content-range"]).toBeUndefined();
      expect(whole.body.toString()).toBe("0123456789");
    }
  });

  it("leaves a downloaded JSON file uncompressed, so its length and ranges describe the bytes that cross", async () => {
    const json = JSON.stringify({ rows: Array.from({ length: 400 }, (_, i) => ({ i })) });
    await fs.writeFile(path.join(dir, "rows.json"), json);

    const whole = await get(contentPath("rows.json"), { "accept-encoding": "br, gzip" });
    expect(whole.headers["content-encoding"]).toBeUndefined();
    expect(whole.headers["content-length"]).toBe(String(Buffer.byteLength(json)));
    expect(whole.body.toString()).toBe(json);

    const part = await get(contentPath("rows.json"), {
      "accept-encoding": "br, gzip",
      range: "bytes=0-7",
    });
    expect(part.status).toBe(206);
    expect(part.headers["content-encoding"]).toBeUndefined();
    expect(part.body.toString()).toBe(json.slice(0, 8));
  });

  it("carries a range through the proxy to a machine and back", async () => {
    const proxy = machinesProxy(async () => ({
      agent: new http.Agent(),
      port,
      cookie,
      adoptedAt: null,
      session: 1,
    }));

    const res = await proxy(
      new Request(`http://hub.local${SERVER_PROXY_PREFIX}${MACHINE}${contentPath("digits.txt")}`, {
        headers: { range: "bytes=4-" },
      }),
      { userId: "admin" },
    );

    expect(res?.status).toBe(206);
    expect(res!.headers.get("content-range")).toBe("bytes 4-9/10");
    expect(res!.headers.get("content-length")).toBe("6");
    expect(res!.headers.get("accept-ranges")).toBe("bytes");
    expect(await res!.text()).toBe("456789");
  });
});

describe("a video or audio file played inline", () => {
  it("streams a video past the read cap inline, and answers a seek with just its bytes", async () => {
    const file = path.join(dir, "teaser.mp4");
    const handle = await fs.open(file, "w");
    try {
      await handle.write(Buffer.from("ftyp"), 0, 4, 4);
      await handle.write(Buffer.from("SEEK"), 0, 4, LONG_VIDEO - 1024);
      await handle.truncate(LONG_VIDEO);
    } finally {
      await handle.close();
    }

    const start = await get(contentPath("teaser.mp4", false), { range: "bytes=0-" }, true);
    expect(start.status).toBe(206);
    expect(start.headers["content-type"]).toBe("video/mp4");
    expect(start.headers["content-disposition"]).toContain("inline");
    expect(start.headers["accept-ranges"]).toBe("bytes");
    expect(start.headers["content-range"]).toBe(`bytes 0-${LONG_VIDEO - 1}/${LONG_VIDEO}`);
    expect(start.body.subarray(4, 8).toString()).toBe("ftyp");

    const whole = await get(contentPath("teaser.mp4", false), {}, true);
    expect(whole.status).toBe(200);
    expect(whole.headers["content-length"]).toBe(String(LONG_VIDEO));

    const seek = await get(contentPath("teaser.mp4", false), {
      range: `bytes=${LONG_VIDEO - 1024}-${LONG_VIDEO - 1021}`,
    });
    expect(seek.status).toBe(206);
    expect(seek.headers["content-disposition"]).toContain("inline");
    expect(seek.body.toString()).toBe("SEEK");
  });

  it("answers an audio seek on a machine's file through the proxy", async () => {
    await fs.writeFile(path.join(dir, "voice.mp3"), "ID3-voice-memo");
    const proxy = machinesProxy(async () => ({
      agent: new http.Agent(),
      port,
      cookie,
      adoptedAt: null,
      session: 1,
    }));

    const res = await proxy(
      new Request(
        `http://hub.local${SERVER_PROXY_PREFIX}${MACHINE}${contentPath("voice.mp3", false)}`,
        { headers: { range: "bytes=4-" } },
      ),
      { userId: "admin" },
    );

    expect(res?.status).toBe(206);
    expect(res!.headers.get("content-type")).toBe("audio/mpeg");
    expect(res!.headers.get("content-disposition")).toContain("inline");
    expect(res!.headers.get("content-range")).toBe("bytes 4-13/14");
    expect(await res!.text()).toBe("voice-memo");
  });

  it("still reads a text file whole inline, ignoring a range", async () => {
    const inline = await get(contentPath("digits.txt", false), { range: "bytes=2-4" });
    expect(inline.status).toBe(200);
    expect(inline.headers["accept-ranges"]).toBeUndefined();
    expect(inline.body.toString()).toBe("0123456789");
  });
});
