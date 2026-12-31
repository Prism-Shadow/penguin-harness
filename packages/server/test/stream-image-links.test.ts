/**
 * Images on the Web App's Session stream go as links (spec 05, "Images on the stream go as
 * links"): the real app and a real core Session on the loopback model (live-session.ts), read over
 * HTTP SSE and over a real API socket.
 *
 * - Given a photo sent in a Task and a tool output with a screenshot (read_file on a PNG), the
 *   HTTP stream writes both as `/api/sessions/<id>/stream-image/<sha256>` links and carries no
 *   image bytes; each link answers its image's bytes, typed and immutable; the cookie door's AMSP
 *   stream of the same channel still carries both inline; and the screenshot link's hint finds
 *   its image in the Session's Trace, where it is found once the channel has let it go. The
 *   photo's does not: the Trace records a sent image as a `penguin-file:` reference to the
 *   Session scratchpad (PRFC-0040), with no inline copy to find.
 * - Given photos sent while the stream is read over the API socket, the socket's event frames
 *   carry the same links and no image bytes.
 * - Given the hub has reclaimed the idle channel, a link answers 404 `stream_image_not_found`,
 *   and a stream resumed from an id of the old channel is told `resync_required` (the page
 *   rebuilds from history).
 */
import { writeFile } from "node:fs/promises";
import type { Server as HttpServer } from "node:http";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import { WebSocket } from "ws";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { apiSocketPath } from "../src/api/types.js";
import type { SessionCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";

const P = "default_project";
const A = "default_agent";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
/** A distinct PNG per `n` (bytes after IEND change the digest, not the picture). */
const pngBytes = (n: number) => Buffer.concat([PNG, Buffer.alloc(n * 1024, n)]);
const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;
const LINK = /^\/api\/sessions\/([^/]+)\/stream-image\/([0-9a-f]{64})$/;

interface SseFrame {
  event?: string;
  id?: string;
  data: string;
}

/** An SSE body read frame by frame; `text` is everything read so far. */
function sseReader(res: Response) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const frames: SseFrame[] = [];
  let buf = "";
  const state = { text: "" };
  return {
    frames,
    state,
    async until(match: (f: SseFrame) => boolean, timeoutMs = 20_000): Promise<SseFrame> {
      const deadline = Date.now() + timeoutMs;
      for (let seen = 0; ;) {
        for (; seen < frames.length; seen++) if (match(frames[seen]!)) return frames[seen]!;
        if (Date.now() > deadline) throw new Error("the stream never got there");
        const { done, value } = await reader.read();
        if (done) throw new Error("the stream ended first");
        const chunk = decoder.decode(value, { stream: true });
        state.text += chunk;
        buf += chunk;
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const raw = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          if (raw.startsWith(":") || raw.trim() === "") continue;
          const frame: SseFrame = { data: "" };
          for (const line of raw.split("\n")) {
            if (line.startsWith("event:")) frame.event = line.slice(6).trim();
            else if (line.startsWith("id:")) frame.id = line.slice(3).trim();
            else if (line.startsWith("data:")) frame.data += line.slice(5).trimStart();
          }
          frames.push(frame);
        }
      }
    },
    close: () => reader.cancel().catch(() => undefined),
  };
}

const recordOf = (f: SseFrame): AmspRecord | null =>
  f.event === undefined || f.event === "message" ? (JSON.parse(f.data) as AmspRecord) : null;
const kindOf = (r: AmspRecord | null) => (r?.payload as { type?: string } | undefined)?.type;
const isTaskEnd = (f: SseFrame) => kindOf(recordOf(f)) === "task_end";

/** The user image and tool output images of the records, as written. */
function imagesOf(records: AmspRecord[]): { sent: string[]; tool: string[] } {
  const sent: string[] = [];
  const tool: string[] = [];
  for (const r of records) {
    const p = r.payload as { type?: string; image_url?: string; images?: string[] };
    if (p.type === "image_url") sent.push(p.image_url!);
    if (p.type === "tool_call_output") tool.push(...(p.images ?? []));
  }
  return { sent, tool };
}

describe("images on the Web App's stream go as links", { timeout: 60_000 }, () => {
  let t: TestApp;
  let mock: MockLLM;
  let cookie: string;
  let admin: ReturnType<typeof apiClient>;
  let server: ReturnType<typeof serve>;
  let port: number;
  /** The model's next answers; once empty, a plain text. */
  const replies: MockReply[] = [];
  /** The first scenario's Session, links and stream position, for the reclaim scenario. */
  const first = { sessionId: "", links: [] as string[], lastEventId: "" };

  const get = (url: string, headers: Record<string, string> = {}) =>
    t.app.request(url, { headers: { cookie, ...headers } });

  async function newSession(): Promise<{ sessionId: string; workspace: string }> {
    const res = await admin.post(`/api/projects/${P}/agents/${A}/sessions`, {
      approvalMode: "allow-all",
    });
    expect(res.status).toBe(201);
    const { session } = (await res.json()) as SessionCreateResponse;
    return { sessionId: session.sessionId, workspace: session.workspace };
  }

  beforeAll(async () => {
    mock = await startMockLLM((n) => replies.shift() ?? `reply ${n}`);
    t = await createTestApp({ titles: { maybeGenerate: () => {} } });
    cookie = (await loginAdmin(t.app)).cookie;
    admin = apiClient(t.app, cookie);
    const models = await admin.put(`/api/projects/${P}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          clientType: "ant-messages",
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status, await models.text()).toBe(200);
    await new Promise<void>((resolve) => {
      server = serve({ fetch: t.app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
        port = info.port;
        resolve();
      });
    });
    attachTerminalWebSocket(server as unknown as HttpServer, {
      hmr: t.deps.hmr,
      authService: t.deps.authService,
      log: () => undefined,
    });
  });
  afterAll(async () => {
    await t.deps.manager.shutdown();
    (server as unknown as HttpServer).closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await t.cleanup();
    await mock.close();
  });

  it("the HTTP stream links a photo and a screenshot, the links answer, and the AMSP door stays inline", async () => {
    const { sessionId, workspace } = await newSession();
    const photo = pngBytes(1);
    const shot = pngBytes(2);
    const shotPath = path.join(workspace, "shot.png");
    await writeFile(shotPath, shot);
    replies.push(
      { toolUse: { id: "toolu_shot", name: "read_file", input: { file_path: shotPath } } },
      "Seen both.",
    );

    const web = sseReader(await get(`/api/sessions/${sessionId}/stream`));
    const door = sseReader(await get(`/api/sessions/${sessionId}/amsp`));
    const channel = t.deps.channels.get(sessionId);
    await waitFor(() => channel.subscriberCount === 2);

    const task = await admin.post(`/api/sessions/${sessionId}/tasks`, {
      input: [
        { type: "text", text: "Look at this, then at shot.png" },
        { type: "image_url", imageUrl: dataUrl(photo) },
      ],
    });
    expect(task.status).toBe(202);
    const end = await web.until(isTaskEnd);
    await door.until(isTaskEnd);
    await web.close();
    await door.close();

    // The Web App's stream: links, and no image bytes at all.
    expect(web.state.text).not.toContain("data:image/");
    const written = imagesOf(web.frames.map(recordOf).filter((r) => r !== null));
    expect(written.sent).toHaveLength(1);
    expect(written.tool).toHaveLength(1);
    for (const link of [...written.sent, ...written.tool]) {
      expect(LINK.exec(link)?.[1]).toBe(sessionId);
    }
    for (const [link, bytes] of [
      [written.sent[0]!, photo],
      [written.tool[0]!, shot],
    ] as const) {
      const res = await get(link);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
      expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
    }

    // The AMSP door of the same channel: the bytes, as ever.
    const inline = imagesOf(door.frames.map(recordOf).filter((r) => r !== null));
    expect(inline).toEqual({ sent: [dataUrl(photo)], tool: [dataUrl(shot)] });

    // What the table keeps once it lets an image go — the complete record's timestamp — finds
    // the screenshot in the Trace. The sent photo is recorded there as a scratchpad reference, so
    // the Trace holds no copy of the bytes the link names.
    for (const link of [...written.sent, ...written.tool]) {
      const digest = LINK.exec(link)![2]!;
      const record = web.frames
        .map(recordOf)
        .find(
          (r) =>
            (kindOf(r) === "image_url" || kindOf(r) === "tool_call_output") &&
            JSON.stringify(r!.payload).includes(digest),
        )!;
      const found = await t.deps.traceService.findStreamImage(
        P,
        A,
        sessionId,
        { sessionId, timestamp: record.timestamp },
        digest,
      );
      if (link === written.sent[0]) expect(found).toBeNull();
      else expect(found?.bytes.equals(shot)).toBe(true);
    }

    first.sessionId = sessionId;
    first.links = [...written.sent, ...written.tool];
    first.lastEventId = end.id!;
  });

  it("the API socket writes the same links and no image bytes", async () => {
    const { sessionId } = await newSession();
    const photos = [pngBytes(3), pngBytes(4), pngBytes(5)];
    replies.push("Three photos.");

    const ws = new WebSocket(`ws://127.0.0.1:${port}${apiSocketPath()}`, {
      headers: { host: `localhost:${port}`, cookie },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const events: Array<{ event: string; data: string }> = [];
    let accepted: number | null = null;
    const ended = new Promise<void>((resolve) => {
      ws.on("message", (raw) => {
        const frame = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (frame.id === 2 && "status" in frame) accepted = frame.status as number;
        if (frame.id !== 1 || !("event" in frame)) return;
        const event = { event: frame.event as string, data: frame.data as string };
        events.push(event);
        if (
          event.event === "message" &&
          kindOf(JSON.parse(event.data) as AmspRecord) === "task_end"
        ) {
          resolve();
        }
      });
    });
    ws.send(
      JSON.stringify({
        id: 1,
        call: {
          method: "GET",
          path: `/api/sessions/${sessionId}/stream`,
          headers: { accept: "text/event-stream" },
        },
      }),
    );
    await waitFor(() => t.deps.channels.get(sessionId).subscriberCount === 1, 5000);
    ws.send(
      JSON.stringify({
        id: 2,
        call: {
          method: "POST",
          path: `/api/sessions/${sessionId}/tasks`,
          body: {
            input: [
              { type: "text", text: "Three photos" },
              ...photos.map((p) => ({ type: "image_url", imageUrl: dataUrl(p) })),
            ],
          },
        },
      }),
    );
    await ended;
    ws.close();

    expect(accepted).toBe(202);
    expect(events.some((e) => e.data.includes("data:image/"))).toBe(false);
    const records = events
      .filter((e) => e.event === "message")
      .map((e) => JSON.parse(e.data) as AmspRecord);
    const { sent } = imagesOf(records);
    expect(sent.map((l) => LINK.exec(l)?.[1])).toEqual([sessionId, sessionId, sessionId]);
    for (const [i, link] of sent.entries()) {
      const res = await get(link);
      expect(Buffer.from(await res.arrayBuffer()).equals(photos[i]!)).toBe(true);
    }
  });

  it("once the hub reclaims the idle channel, a link is gone and a resumed stream is told to resync", async () => {
    expect(first.links.length).toBeGreaterThan(0);
    await waitFor(() => t.deps.channels.get(first.sessionId).subscriberCount === 0);
    await waitFor(() => t.deps.manager.statusOf(first.sessionId) === "idle");
    t.deps.channels.sweep(Date.now() + 31 * 60 * 1000);
    expect(t.deps.channels.peek(first.sessionId)).toBeUndefined();

    const gone = await get(first.links[0]!);
    expect(gone.status).toBe(404);
    expect(((await gone.json()) as { error: { code: string } }).error.code).toBe(
      "stream_image_not_found",
    );

    const resumed = sseReader(
      await get(`/api/sessions/${first.sessionId}/stream`, { "last-event-id": first.lastEventId }),
    );
    const told = await resumed.until((f) => f.event === "server_event");
    await resumed.close();
    expect(JSON.parse(told.data)).toEqual({ type: "resync_required" });
  });
});
