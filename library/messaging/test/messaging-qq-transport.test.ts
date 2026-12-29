/**
 * The QQ production adapter — the half of the channel that talks to Tencent, under the fake
 * transport messaging-qq.test.ts drives the connector with: the access-token cache, the
 * OpenAPI POST with its 401 replay and its two error families, and the gateway session's
 * handshake, heartbeat and reconnect protocol.
 *
 * - One token is bought and shared by a burst of sends, re-bought inside its refresh margin,
 *   never cached forever on a missing TTL; a refused exchange names the platform's reason and
 *   never the secret.
 * - A passive reply posts to its scene's endpoint as text, or as msg_type 2 with `content`
 *   emptied; a refusal is a QQApiError (a 4xx one a defect, a 5xx one recovering) and a
 *   transfer failure a recovering channel error; a 401 is replayed once on a fresh token; the
 *   one failure this product can provoke leads with the rule.
 * - The gateway identifies with the one subscribed intent; resumes after a drop that keeps
 *   the session and re-identifies after one that does not; forgets the session on
 *   INVALID_SESSION and reconnects on RECONNECT (the asked-for reconnect routine, the refused
 *   resume not); stops for good on a delisted or banned bot; types every close it reports and
 *   calls only the self-clearing ones recovering (a routine close does not silence the outage
 *   after it); drops a socket that stops acknowledging heartbeats or never handshakes, both
 *   routine; judges the token exchange and the gateway lookup the way it judges a send; opens
 *   nothing once closed.
 *
 * Nothing here opens a socket: the global fetch is the suite's fetch fake, restored after
 * every case, and the gateway runs on a fake socket passed through
 * `QQTransportOpts.createSocket` — hooks rather than module mocks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { QQCredentials, QQGatewayFrame, QQInboundEvent, QQSocket } from "../src/qq-api.js";
import {
  QQ_API_BASE,
  QQ_INTENT_GROUP_AND_C2C,
  QQApiError,
  createQQTransport,
} from "../src/qq-api.js";
import { MessagingChannelError, MessagingConnectionClosedError } from "../src/connector.js";
import { createHash } from "node:crypto";
import { MessagingMediaTooLargeError } from "../src/media.js";
import { messagingErrorKind } from "../src/error-kind.js";
import { jsonResponse, stubFetch, waitFor, type FetchCall } from "./helpers.js";

const CREDS: QQCredentials = { appId: "102000001", appSecret: "qq-app-secret-ABCD-1234" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Gateway opcodes, spelled out here so a test asserts the wire number rather than a name. */
const OP_DISPATCH = 0;
const OP_HEARTBEAT = 1;
const OP_IDENTIFY = 2;
const OP_RESUME = 6;
const OP_RECONNECT = 7;
const OP_INVALID_SESSION = 9;
const OP_HELLO = 10;
const OP_HEARTBEAT_ACK = 11;

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Stands the suite's fetch fake in for the global fetch. `answer` decides a call's response;
 * returning null gives the default — a valid token and a gateway URL, the two calls almost
 * every test needs before it reaches the thing it is actually about.
 */
function stubQQ(answer: (call: FetchCall, index: number) => Response | null = () => null) {
  return stubFetch((call, index) => {
    const answered = answer(call, index);
    if (answered !== null) return answered;
    if (call.url.endsWith("/app/getAppAccessToken")) {
      return jsonResponse({ access_token: `token-${index + 1}`, expires_in: 7200 });
    }
    if (call.url.endsWith("/gateway")) return jsonResponse({ url: "wss://gateway.example/ws" });
    if (call.url.includes("/v2/")) return jsonResponse({}, 200);
    throw new Error(`unexpected fetch: ${call.url}`);
  }).calls;
}

// ---------------------------------------------------------------------------
// A fake socket: every frame in and out is the test's, and no I/O happens.
// ---------------------------------------------------------------------------

class FakeSocket {
  /** WebSocket.OPEN; the session only ever writes into a socket in this state. */
  readyState = 1;
  readonly sent: QQGatewayFrame[] = [];
  closes = 0;
  /** Answer every heartbeat with HEARTBEAT_ACK, as a healthy gateway does. */
  autoAck = true;
  private readonly listeners = new Map<string, ((evt: never) => void)[]>();

  constructor(readonly url: string) {}

  // The seam's own three signatures, so the fake is assignable to QQSocket rather than
  // cast into it: a fake whose listener shape has drifted should not compile.
  addEventListener(type: "message", fn: (evt: { data: unknown }) => void): void;
  addEventListener(type: "error", fn: () => void): void;
  addEventListener(type: "close", fn: (evt: { code: number }) => void): void;
  addEventListener(type: string, fn: (evt: never) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    const frame = JSON.parse(data) as QQGatewayFrame;
    this.sent.push(frame);
    if (frame.op === OP_HEARTBEAT && this.autoAck) this.deliver({ op: OP_HEARTBEAT_ACK });
  }

  close(): void {
    this.closes += 1;
    this.readyState = 3;
  }

  /** Pushes one frame in, as a dispatch would. */
  deliver(frame: QQGatewayFrame): void {
    this.emit("message", { data: JSON.stringify(frame) });
  }

  /** The far end closed with this code. */
  drop(code: number): void {
    this.readyState = 3;
    this.emit("close", { code });
  }

  /** The frames of one opcode, in order. */
  frames(op: number): QQGatewayFrame[] {
    return this.sent.filter((f) => f.op === op);
  }

  private emit(type: string, evt: { data?: unknown; code?: number }): void {
    for (const fn of this.listeners.get(type) ?? []) (fn as (e: unknown) => void)(evt);
  }
}

/** A gateway under test: the transport, the sockets it opened, and what it reported. */
interface Harness {
  sockets: FakeSocket[];
  inbound: QQInboundEvent[];
  errors: unknown[];
  readies: number;
  open(): Promise<{ close(): void }>;
}

function harnessOf(opts: { handshakeTimeoutMs?: number; retryMs?: number } = {}): Harness {
  const sockets: FakeSocket[] = [];
  const inbound: QQInboundEvent[] = [];
  const errors: unknown[] = [];
  const state = { readies: 0 };
  const transport = createQQTransport({
    gatewayRetryMs: () => opts.retryMs ?? 5,
    createSocket: (url): QQSocket => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    // Long enough that a test which is not about this deadline never trips it.
    handshakeTimeoutMs: opts.handshakeTimeoutMs ?? 10_000,
  });
  return {
    sockets,
    inbound,
    errors,
    get readies() {
      return state.readies;
    },
    async open() {
      const conn = await transport.openGateway(CREDS, {
        onMessage: (evt) => {
          inbound.push(evt);
        },
        onReady: () => {
          state.readies += 1;
        },
        onError: (err) => {
          errors.push(err);
        },
      });
      await waitFor(() => sockets.length > 0);
      return conn;
    },
  };
}

/** HELLO → (IDENTIFY | RESUME) → READY, the handshake every connected test starts from. */
function handshake(socket: FakeSocket, sessionId = "gw-session-1", intervalMs = 45_000): void {
  socket.deliver({ op: OP_HELLO, d: { heartbeat_interval: intervalMs } });
  socket.deliver({ op: OP_DISPATCH, t: "READY", s: 1, d: { session_id: sessionId } });
}

// ---------------------------------------------------------------------------

describe("the QQ access-token cache", () => {
  afterEach(() => vi.useRealTimers());

  it("buys one token and reuses it, whatever a burst of sends asks for", async () => {
    const calls = stubQQ();
    const bot = createQQTransport().createClient(CREDS);
    // Concurrent, so the cache is asked before the first exchange has resolved: without
    // the in-flight collapse each of these buys its own token, and the endpoint answers
    // 100001 Too many requests.
    await Promise.all([bot.checkCredentials(), bot.checkCredentials(), bot.checkCredentials()]);
    await bot.checkCredentials();
    const exchanges = calls.filter((c) => c.url.endsWith("/app/getAppAccessToken"));
    expect(exchanges).toHaveLength(1);
    expect(exchanges[0]!.method).toBe("POST");
    // The exchange is the only call that carries the secret, and it carries it as the
    // platform's own field names.
    expect(JSON.parse(exchanges[0]!.body)).toEqual({
      appId: CREDS.appId,
      clientSecret: CREDS.appSecret,
    });
  });

  it("re-buys once the token is inside its refresh margin", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const calls = stubQQ((call) =>
      call.url.endsWith("/app/getAppAccessToken")
        ? // Quoted, which is what the platform's own response example returns even though
          // its field table calls the field a number.
          jsonResponse({ access_token: `t${Date.now()}`, expires_in: "120" })
        : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    await bot.checkCredentials();
    // Inside the cached life (120s less the documented 60s overlap).
    vi.setSystemTime(Date.now() + 30_000);
    await bot.checkCredentials();
    expect(calls).toHaveLength(1);
    // Past it. The old token stays valid for the overlap, so refreshing here can never
    // strand a request already in flight.
    vi.setSystemTime(Date.now() + 40_000);
    await bot.checkCredentials();
    expect(calls).toHaveLength(2);
  });

  it("caps a missing or nonsensical TTL at the platform's own ceiling instead of caching forever", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const calls = stubQQ((call) =>
      call.url.endsWith("/app/getAppAccessToken") ? jsonResponse({ access_token: "no-ttl" }) : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    await bot.checkCredentials();
    vi.setSystemTime(Date.now() + 7100 * 1000);
    await bot.checkCredentials();
    expect(calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + 100 * 1000);
    await bot.checkCredentials();
    expect(calls).toHaveLength(2);
  });

  it("reports a refused exchange with the platform's reason and never with the secret", async () => {
    stubQQ((call) =>
      call.url.endsWith("/app/getAppAccessToken")
        ? jsonResponse({ code: 100007, message: "appid invalid" }, 400)
        : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    const err = await bot.checkCredentials().then(
      () => "",
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    expect(err).toContain("appid invalid");
    expect(err).toContain("100007");
    expect(err).not.toContain(CREDS.appSecret);
  });
});

describe("the QQ OpenAPI send", () => {
  const args = {
    kind: "c2c" as const,
    openid: "user_openid_aaa",
    content: "hello",
    msgId: "msg_1",
    msgSeq: 2,
  };

  it("posts a passive reply to the scene's own endpoint, as plain text", async () => {
    const calls = stubQQ();
    const bot = createQQTransport().createClient(CREDS);
    await bot.sendMessage(args);
    await bot.sendMessage({ ...args, kind: "group", openid: "group_openid_bbb" });
    const sends = calls.filter((c) => c.url.includes("/v2/"));
    expect(sends.map((c) => c.url)).toEqual([
      `${QQ_API_BASE}/v2/users/user_openid_aaa/messages`,
      `${QQ_API_BASE}/v2/groups/group_openid_bbb/messages`,
    ]);
    expect(sends[0]!.headers.get("authorization")).toBe("QQBot token-1");
    expect(JSON.parse(sends[0]!.body)).toEqual({
      content: "hello",
      msg_type: 0,
      msg_id: "msg_1",
      msg_seq: 2,
    });
  });

  it("posts a markdown reply as msg_type 2, with `content` emptied as the platform requires", async () => {
    const calls = stubQQ();
    const bot = createQQTransport().createClient(CREDS);
    await bot.sendMessage({ ...args, markdown: "## Head\n\n**bold**" });
    const sent = calls.filter((c) => c.url.includes("/v2/"))[0]!;
    // "传了 markdown 后此字段必须为空" — a payload carrying both is rejected, so `content`
    // goes out empty rather than merely ignored. The deprecated template fields are absent.
    expect(JSON.parse(sent.body)).toEqual({
      content: "",
      msg_type: 2,
      markdown: { content: "## Head\n\n**bold**" },
      msg_id: "msg_1",
      msg_seq: 2,
    });
  });

  it("types a refusal as QQApiError and a transfer failure as one that recovers", async () => {
    // The distinction the markdown-to-text fallback turns on: the platform answered and
    // delivered nothing, so another form of the same message is safe to send — where a
    // request that never completed may already have been delivered.
    const sendError = () =>
      createQQTransport()
        .createClient(CREDS)
        .sendMessage(args)
        .catch((e: unknown) => e);

    stubQQ((call) =>
      call.url.includes("/v2/") ? jsonResponse({ err_code: 40054001 }, 400) : null,
    );
    const refused = await sendError();
    expect(refused).toBeInstanceOf(QQApiError);
    expect((refused as QQApiError).code).toBe(40054001);
    // A 4xx refusal meets the same no next time: the error table keeps it a defect.
    expect((refused as QQApiError).recovers).toBe(false);
    expect(messagingErrorKind(refused, "messaging_send_failed")).toBe("unexpected");

    stubQQ((call) => (call.url.includes("/v2/") ? jsonResponse({ err_code: 22009 }, 503) : null));
    const faulted = await sendError();
    // The platform's own fault, whatever its code says: the next send goes through.
    expect(faulted).toBeInstanceOf(QQApiError);
    expect(messagingErrorKind(faulted, "messaging_send_failed")).toBe("expected");

    stubQQ((call) => {
      if (!call.url.includes("/v2/")) return null;
      throw new TypeError("fetch failed");
    });
    const lost = await sendError();
    expect(lost).toBeInstanceOf(MessagingChannelError);
    expect(lost).not.toBeInstanceOf(QQApiError);
    expect((lost as MessagingChannelError).recovers).toBe(true);
    expect(messagingErrorKind(lost, "messaging_send_failed")).toBe("expected");
  });

  it("replays a 401 once on a fresh token, and gives up rather than looping", async () => {
    // A secret rotated in the console, or a clock further off than the refresh margin
    // covers: the cached token died before its stated expiry.
    const calls = stubQQ((call) =>
      call.url.includes("/v2/") ? jsonResponse({ code: 11244 }, 401) : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    await expect(bot.sendMessage(args)).rejects.toThrow(/Message send failed/);
    expect(calls.map((c) => c.url.replace(QQ_API_BASE, ""))).toEqual([
      "/app/getAppAccessToken",
      "/v2/users/user_openid_aaa/messages",
      // The invalidated cache buys a new token, and the send is tried once more...
      "/app/getAppAccessToken",
      "/v2/users/user_openid_aaa/messages",
    ]);
  });

  it("leads the one failure this product can provoke with the rule behind it", async () => {
    stubQQ((call) =>
      call.url.includes("/v2/")
        ? // Both families in one body, which is where the precedence matters: the OpenAPI
          // answers `err_code` and the token endpoint answers `code`.
          jsonResponse({ err_code: 40034128, code: 500, message: "msg over limit" }, 400)
        : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    const err = await bot.sendMessage(args).then(
      () => "",
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    expect(err).toContain("only a few replies");
    expect(err).toContain("40034128");
    expect(err).not.toContain("500");
  });
});

describe("the QQ rich-media upload and send", () => {
  const where = { kind: "c2c" as const, openid: "user_openid_aaa" };
  const md5 = (bytes: Uint8Array) => createHash("md5").update(bytes).digest("hex");

  it("registers a small file inline as base64 and sends the returned file_info as msg_type 7", async () => {
    const calls = stubQQ((call) =>
      call.url.endsWith("/files")
        ? jsonResponse({ file_uuid: "u", file_info: "INFO-1", ttl: 300 })
        : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    const info = await bot.uploadFile({
      ...where,
      fileType: 1,
      fileName: "chart.png",
      data: Buffer.from("png-bytes"),
    });
    expect(info).toBe("INFO-1");
    await bot.sendMessage({ ...where, content: "", msgId: "msg_1", msgSeq: 2, fileInfo: info });
    const v2 = calls.filter((c) => c.url.includes("/v2/"));
    expect(v2.map((c) => [c.method, c.url])).toEqual([
      ["POST", `${QQ_API_BASE}/v2/users/user_openid_aaa/files`],
      ["POST", `${QQ_API_BASE}/v2/users/user_openid_aaa/messages`],
    ]);
    expect(JSON.parse(v2[0]!.body)).toEqual({
      file_type: 1,
      file_name: "chart.png",
      file_data: Buffer.from("png-bytes").toString("base64"),
      srv_send_msg: false,
    });
    // The handle alone: no `content`, no `markdown`.
    expect(JSON.parse(v2[1]!.body)).toEqual({
      msg_type: 7,
      media: { file_info: "INFO-1" },
      msg_id: "msg_1",
      msg_seq: 2,
    });
  });

  it("uses the group endpoints for a group", async () => {
    const calls = stubQQ((call) =>
      call.url.endsWith("/files") ? jsonResponse({ file_info: "G-INFO" }) : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    const info = await bot.uploadFile({
      kind: "group",
      openid: "group_openid_bbb",
      fileType: 4,
      fileName: "a.pdf",
      data: Buffer.from("x"),
    });
    await bot.sendMessage({
      kind: "group",
      openid: "group_openid_bbb",
      content: "",
      msgId: "m",
      msgSeq: 1,
      fileInfo: info,
    });
    expect(calls.filter((c) => c.url.includes("/v2/")).map((c) => c.url)).toEqual([
      `${QQ_API_BASE}/v2/groups/group_openid_bbb/files`,
      `${QQ_API_BASE}/v2/groups/group_openid_bbb/messages`,
    ]);
  });

  it("uploads a large file in parts: prepare, PUT each part unauthenticated, finish each, then merge", async () => {
    const data = Buffer.alloc(3_600_000, 7);
    const blockSize = 2_000_000;
    let putAttempts = 0;
    const calls = stubQQ((call) => {
      if (call.url.endsWith("/upload_prepare")) {
        return jsonResponse({
          upload_id: "up-1",
          block_size: String(blockSize),
          parts: [
            {
              index: 0,
              presigned_url: "https://cos.example/p0?sig=a",
              block_size: String(blockSize),
            },
            {
              index: 1,
              presigned_url: "https://cos.example/p1?sig=b",
              block_size: String(blockSize),
            },
          ],
          upload_config: { concurrency: 1, retry_timeout: 300, retry_delay: 1 },
        });
      }
      if (call.url.startsWith("https://cos.example/")) {
        putAttempts += 1;
        // The first attempt at part 0 fails and is retried.
        return putAttempts === 1
          ? new Response("", { status: 503 })
          : new Response("", { status: 200 });
      }
      if (call.url.endsWith("/upload_part_finish")) return jsonResponse({});
      if (call.url.endsWith("/files")) return jsonResponse({ file_info: "BIG-INFO", ttl: 0 });
      return null;
    });
    const bot = createQQTransport({ upload: { retryDelayMs: 0 } }).createClient(CREDS);
    expect(await bot.uploadFile({ ...where, fileType: 4, fileName: "big.bin", data })).toBe(
      "BIG-INFO",
    );
    const v2 = calls.filter((c) => c.url.includes("/v2/"));
    expect(v2.map((c) => c.url)).toEqual([
      `${QQ_API_BASE}/v2/users/user_openid_aaa/upload_prepare`,
      `${QQ_API_BASE}/v2/users/user_openid_aaa/upload_part_finish`,
      `${QQ_API_BASE}/v2/users/user_openid_aaa/upload_part_finish`,
      `${QQ_API_BASE}/v2/users/user_openid_aaa/files`,
    ]);
    expect(JSON.parse(v2[0]!.body)).toEqual({
      file_type: 4,
      file_size: "3600000",
      file_name: "big.bin",
      md5: md5(data),
      sha1: createHash("sha1").update(data).digest("hex"),
      // The whole file is under the 10002432-byte window, so the window hash is the file's.
      md5_10m: md5(data),
    });
    const puts = calls.filter((c) => c.method === "PUT");
    // Part 0 twice (one retry), part 1 once; the parts are the file cut at block_size.
    expect(puts.map((c) => [c.url, c.bytes.length])).toEqual([
      ["https://cos.example/p0?sig=a", blockSize],
      ["https://cos.example/p0?sig=a", blockSize],
      ["https://cos.example/p1?sig=b", 1_600_000],
    ]);
    // The bot's token goes to api.bot.qq.com only, never to the storage host.
    expect(puts.every((c) => c.headers.get("authorization") === null)).toBe(true);
    expect(JSON.parse(v2[1]!.body)).toEqual({
      upload_id: "up-1",
      part_index: 0,
      block_size: String(blockSize),
      md5: md5(data.subarray(0, blockSize)),
    });
    expect(JSON.parse(v2[3]!.body)).toEqual({
      file_type: 4,
      file_name: "big.bin",
      upload_id: "up-1",
      srv_send_msg: false,
    });
  });

  it("types an upload refusal with the platform's code, so the connector can react to it", async () => {
    stubQQ((call) =>
      call.url.endsWith("/files")
        ? jsonResponse({ code: 850019, message: "unsupported file format" }, 400)
        : null,
    );
    const bot = createQQTransport().createClient(CREDS);
    const err = await bot
      .uploadFile({ ...where, fileType: 1, fileName: "a.bmp", data: Buffer.from("x") })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QQApiError);
    expect((err as QQApiError).code).toBe(850019);
    expect((err as QQApiError).message).toContain("Upload failed");
  });

  it("downloads an attachment with no QQ credentials, refusing at the byte that crosses the cap", async () => {
    const calls = stubFetch((call) =>
      call.url.endsWith("/small")
        ? new Response(Buffer.alloc(10, 1))
        : new Response(Buffer.alloc(5000, 2)),
    ).calls;
    const transport = createQQTransport();
    expect(
      (await transport.fetchAttachment("https://cdn.example/small", 100, "The file")).length,
    ).toBe(10);
    expect(calls[0]!.headers.get("authorization")).toBeNull();
    await expect(
      transport.fetchAttachment("https://cdn.example/big", 100, "The file"),
    ).rejects.toBeInstanceOf(MessagingMediaTooLargeError);
  });
});

describe("the QQ gateway session", () => {
  it("identifies with the one subscribed intent and reports the handshake", async () => {
    const calls = stubQQ();
    const h = harnessOf();
    const conn = await h.open();
    try {
      const socket = h.sockets[0]!;
      expect(socket.url).toBe("wss://gateway.example/ws");
      socket.deliver({ op: OP_HELLO, d: { heartbeat_interval: 45_000 } });
      expect(socket.frames(OP_IDENTIFY)[0]).toMatchObject({
        op: OP_IDENTIFY,
        d: { token: "QQBot token-1", intents: QQ_INTENT_GROUP_AND_C2C, shard: [0, 1] },
      });
      expect(h.readies).toBe(0); // HELLO is not a handshake; READY is
      socket.deliver({ op: OP_DISPATCH, t: "READY", s: 1, d: { session_id: "gw-1" } });
      expect(h.readies).toBe(1);

      socket.deliver({
        op: OP_DISPATCH,
        t: "C2C_MESSAGE_CREATE",
        s: 2,
        d: { id: "m1", content: " status?", author: { user_openid: "u1" } },
      });
      expect(h.inbound).toEqual([
        { kind: "c2c", openid: "u1", messageId: "m1", content: "status?", senderOpenid: "u1" },
      ]);
      // `GET /gateway` is rate limited to 2 requests a minute; one lookup per session.
      expect(calls.filter((c) => c.url.endsWith("/gateway"))).toHaveLength(1);
    } finally {
      conn.close();
    }
  });

  it("resumes after a drop that keeps the session, and re-identifies after one that does not", async () => {
    stubQQ();
    const h = harnessOf();
    const conn = await h.open();
    try {
      handshake(h.sockets[0]!, "gw-1");
      // 4009 is the one drop the platform keeps resumable.
      h.sockets[0]!.drop(4009);
      await waitFor(() => h.sockets.length === 2);
      h.sockets[1]!.deliver({ op: OP_HELLO, d: { heartbeat_interval: 45_000 } });
      expect(h.sockets[1]!.frames(OP_RESUME)[0]).toMatchObject({
        d: { session_id: "gw-1", seq: 1 },
      });
      h.sockets[1]!.deliver({ op: OP_DISPATCH, t: "RESUMED", s: 2 });
      expect(h.readies).toBe(2);

      // 4006 says the handle is dead: the next handshake must start over.
      h.sockets[1]!.drop(4006);
      await waitFor(() => h.sockets.length === 3);
      h.sockets[2]!.deliver({ op: OP_HELLO, d: { heartbeat_interval: 45_000 } });
      expect(h.sockets[2]!.frames(OP_RESUME)).toHaveLength(0);
      expect(h.sockets[2]!.frames(OP_IDENTIFY)).toHaveLength(1);
      // One report per OUTAGE, and there were two: a completed handshake ends the first
      // one, so the drop after it is news rather than a repeat.
      expect(h.errors).toHaveLength(2);
    } finally {
      conn.close();
    }
  });

  it("forgets the session on INVALID_SESSION and reconnects on RECONNECT", async () => {
    stubQQ();
    const h = harnessOf();
    const conn = await h.open();
    try {
      handshake(h.sockets[0]!, "gw-1");
      // Politely asked to reconnect: the session stays resumable.
      h.sockets[0]!.deliver({ op: OP_RECONNECT });
      expect(h.sockets[0]!.closes).toBe(1);
      h.sockets[0]!.drop(1000);
      await waitFor(() => h.sockets.length === 2);
      h.sockets[1]!.deliver({ op: OP_HELLO, d: { heartbeat_interval: 45_000 } });
      expect(h.sockets[1]!.frames(OP_RESUME)).toHaveLength(1);

      // The resume was refused: the handle goes.
      h.sockets[1]!.deliver({ op: OP_INVALID_SESSION });
      h.sockets[1]!.drop(1000);
      await waitFor(() => h.sockets.length === 3);
      h.sockets[2]!.deliver({ op: OP_HELLO, d: { heartbeat_interval: 45_000 } });
      expect(h.sockets[2]!.frames(OP_IDENTIFY)).toHaveLength(1);

      // The two closes look alike on the wire, so their verdicts come from the session: the
      // reconnect the platform asked for is routine, and the refused resume — which loses
      // whatever arrived in the gap — is not, and is reported although the same outage has
      // already reported the routine one.
      expect(h.errors.map((err) => messagingErrorKind(err, "messaging_connect_failed"))).toEqual([
        "expected",
        "unexpected",
      ]);
    } finally {
      conn.close();
    }
  });

  it("stops for good on a delisted or banned bot rather than retrying forever", async () => {
    stubQQ();
    const h = harnessOf();
    const conn = await h.open();
    try {
      handshake(h.sockets[0]!, "gw-1");
      h.sockets[0]!.drop(4914);
      await settle(40); // several backoff rounds at 5ms, had it retried
      expect(h.sockets).toHaveLength(1);
      expect(h.errors).toHaveLength(1);
      expect(String(h.errors[0])).toContain("4914");
    } finally {
      conn.close();
    }
  });

  it("types every close it reports, and calls only the self-clearing ones recovering", async () => {
    // The dashboard's "needs a human" count is read off `recovers` (error-kind.ts), and the
    // reconnect decision behind it lives here — so the verdict is asserted at the socket
    // rather than on a hand-built error, which would only prove the classifier can read a
    // boolean somebody else typed in.
    const verdictOf = async (code: number): Promise<MessagingConnectionClosedError> => {
      let closed: MessagingConnectionClosedError | undefined;
      stubQQ();
      const h = harnessOf();
      const conn = await h.open();
      try {
        handshake(h.sockets[0]!, "gw-1");
        h.sockets[0]!.drop(code);
        await waitFor(() => h.errors.length > 0);
        const err = h.errors[0];
        expect(err).toBeInstanceOf(MessagingConnectionClosedError);
        closed = err as MessagingConnectionClosedError;
        expect(closed.closeCode).toBe(code);
      } finally {
        conn.close();
      }
      return closed!;
    };

    // The platform expiring a long-lived connection, and its own internal-error band: the
    // session is back inside one backoff step with nothing changed anywhere.
    expect((await verdictOf(4009)).recovers).toBe(true);
    expect((await verdictOf(4900)).recovers).toBe(true);
    expect((await verdictOf(4913)).recovers).toBe(true);
    // The transport's own closes: a socket that dropped with no close frame at all, and a server
    // or proxy going away, failing or restarting. The next handshake is the whole of the fix.
    expect((await verdictOf(1006)).recovers).toBe(true);
    expect((await verdictOf(1001)).recovers).toBe(true);
    expect((await verdictOf(1011)).recovers).toBe(true);
    expect((await verdictOf(1014)).recovers).toBe(true);
    // A close nobody explained is not presumed routine.
    expect((await verdictOf(1000)).recovers).toBe(false);
    expect((await verdictOf(1005)).recovers).toBe(false);
    // A rejected token and an intent the bot was never granted reconnect just as eagerly and
    // meet the identical refusal every time, so retrying is not recovery.
    expect((await verdictOf(4004)).recovers).toBe(false);
    expect((await verdictOf(4014)).recovers).toBe(false);
    // A refused session handle recovers only by identifying fresh, which loses whatever
    // arrived in the gap; a delisted bot stops the session outright.
    expect((await verdictOf(4006)).recovers).toBe(false);
    expect((await verdictOf(4007)).recovers).toBe(false);
    expect((await verdictOf(4914)).recovers).toBe(false);
  });

  it("a routine close does not silence the outage that follows it", async () => {
    // One report per outage keeps a backoff loop out of the error table, but a routine close is
    // filed `expected` — so if it kept the slot, a socket the platform expires at 4009 followed
    // by an auth refusal forever would leave the dashboard reading zero defects for a binding
    // that is down until someone changes a credential.
    stubQQ();
    const h = harnessOf();
    const conn = await h.open();
    try {
      handshake(h.sockets[0]!, "gw-1");
      h.sockets[0]!.drop(4009);
      await waitFor(() => h.errors.length === 1);
      expect((h.errors[0] as MessagingConnectionClosedError).recovers).toBe(true);

      // The retry meets a refusal that no reconnect clears: it gets its own record.
      await waitFor(() => h.sockets.length === 2);
      h.sockets[1]!.drop(4004);
      await waitFor(() => h.errors.length === 2);
      expect((h.errors[1] as MessagingConnectionClosedError).recovers).toBe(false);

      // And there it stops: the outage has said what it needed to say.
      await waitFor(() => h.sockets.length === 3);
      h.sockets[2]!.drop(4004);
      await settle(40);
      expect(h.errors).toHaveLength(2);
    } finally {
      conn.close();
    }
  });

  it("what the socket reports is what the recorder classifies, with no help in between", async () => {
    // The two halves are each tested against this class; this is the seam. `messagingErrorKind`
    // is handed the object the gateway raised, exactly as bridge.ts hands it over — so wrapping
    // or re-throwing the error anywhere on that path fails here.
    stubQQ();
    const h = harnessOf();
    const conn = await h.open();
    try {
      handshake(h.sockets[0]!, "gw-1");
      h.sockets[0]!.drop(4009);
      await waitFor(() => h.errors.length === 1);
      expect(messagingErrorKind(h.errors[0], "messaging_connect_failed")).toBe("expected");
    } finally {
      conn.close();
    }
  });

  it("drops a socket that stops acknowledging heartbeats", async () => {
    stubQQ();
    // The test's own clock: how many heartbeats fall into a stretch never depends on the machine.
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    const h = harnessOf();
    const opening = h.open();
    // The token and the gateway are answered in real time; `waitFor` moves the clock meanwhile.
    await vi.waitFor(() => expect(h.sockets).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(5);
    const conn = await opening;
    try {
      const socket = h.sockets[0]!;
      handshake(socket, "gw-1", 20);
      // Healthy first: a socket that answers keeps its heartbeat going, at 20, 40 and 60.
      await vi.advanceTimersByTimeAsync(70);
      expect(socket.frames(OP_HEARTBEAT)).toHaveLength(3);
      expect(socket.closes).toBe(0);

      // Now the far end goes away without a FIN — a NAT or proxy drop. `readyState`
      // stays OPEN, so nothing but this watchdog can notice: at the first beat more than two
      // intervals after the last answer.
      socket.autoAck = false;
      await vi.advanceTimersByTimeAsync(49);
      expect(socket.closes).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(socket.closes).toBe(1);
      expect(h.errors).toHaveLength(1);
      expect(String(h.errors[0])).toContain("heartbeat");
      // A dead pipe the next socket replaces: routine, whatever the retries meet next.
      expect(h.errors[0]).toBeInstanceOf(MessagingChannelError);
      expect(messagingErrorKind(h.errors[0], "messaging_connect_failed")).toBe("expected");
      await vi.waitFor(() => expect(h.sockets).toHaveLength(2));
    } finally {
      conn.close();
    }
  });

  it("drops a socket that opened and then never handshook", async () => {
    stubQQ();
    const h = harnessOf({ handshakeTimeoutMs: 30 });
    const conn = await h.open();
    try {
      // Not one frame: the shape of a proxy that accepted the upgrade and blackholed
      // everything after it. No HELLO means no heartbeat either, so the deadline on the
      // handshake is the only thing covering this.
      await waitFor(() => h.sockets.length === 2);
      expect(h.sockets[0]!.closes).toBe(1);
      expect(h.errors).toHaveLength(1);
      expect(String(h.errors[0])).toContain("handshake");
      expect(messagingErrorKind(h.errors[0], "messaging_connect_failed")).toBe("expected");
    } finally {
      conn.close();
    }
  });

  it("judges the two calls in front of the socket the way it judges a send", async () => {
    // The token exchange and the gateway lookup are plain HTTPS: a request that never arrived
    // may go through next time, and a refusal is judged by its status.
    const firstError = async (answer: (call: FetchCall) => Response | null): Promise<unknown> => {
      stubQQ(answer);
      const errors: unknown[] = [];
      const conn = await createQQTransport({ gatewayRetryMs: () => 5 }).openGateway(CREDS, {
        onMessage: () => {},
        onError: (err) => {
          errors.push(err);
        },
      });
      try {
        await waitFor(() => errors.length > 0);
        return errors[0];
      } finally {
        conn.close();
      }
    };
    const kindOf = (err: unknown) => messagingErrorKind(err, "messaging_connect_failed");

    expect(
      kindOf(
        await firstError((call) => {
          if (call.url.endsWith("/gateway")) throw new TypeError("fetch failed");
          return null;
        }),
      ),
    ).toBe("expected");
    expect(
      kindOf(
        await firstError((call) => {
          if (call.url.endsWith("/app/getAppAccessToken")) throw new TypeError("fetch failed");
          return null;
        }),
      ),
    ).toBe("expected");
    expect(
      kindOf(
        await firstError((call) =>
          call.url.endsWith("/gateway") ? jsonResponse({ message: "busy" }, 502) : null,
        ),
      ),
    ).toBe("expected");
    // A secret the platform refuses stays refused however often it is exchanged.
    expect(
      kindOf(
        await firstError((call) =>
          call.url.endsWith("/app/getAppAccessToken")
            ? jsonResponse({ code: 100007, message: "appid invalid" }, 400)
            : null,
        ),
      ),
    ).toBe("unexpected");
  });

  it("stops opening sockets once the connection is closed", async () => {
    stubQQ();
    const h = harnessOf({ handshakeTimeoutMs: 20 });
    const conn = await h.open();
    handshake(h.sockets[0]!, "gw-1");
    conn.close();
    expect(h.sockets[0]!.closes).toBe(1);
    await settle(60);
    expect(h.sockets).toHaveLength(1);
  });
});
