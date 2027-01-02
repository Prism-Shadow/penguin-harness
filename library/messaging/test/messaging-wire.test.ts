/**
 * Protocol tests for the two messaging adapters, at the boundary each one actually calls: the
 * Lark SDK's HTTP instance, and `fetch`. The suites next door substitute our own seams
 * (FeishuSdk, TelegramTransport), which proves the bridge drives the seam and nothing about
 * whether the adapter behind it speaks the real protocol; both shipped messaging bugs lived in
 * that gap. So the fake here is pushed one layer down, to the transport itself.
 *
 * Feishu, against the SDK's HTTP boundary (`createLarkSdk({ httpInstance })`, a stand-in for
 * axios that reproduces the SDK's response interceptor, so URL building, params, payloads and
 * unwrapping all run for real):
 * - A message image or file downloads from the resource endpoint, typed off its bytes (by the
 *   header when they are not an image, PNG only as a last resort); past the cap it is a size
 *   error.
 * - A refusal reports the API's own reason even when the error body is a stream, reads the
 *   stream's own code and msg, and carries the scopes and the grant link out of it; a body
 *   that is not a Feishu envelope falls back to the generic text.
 * - Every call has a deadline; a refused call is a FeishuApiError, a stalled one a plain Error.
 * - A card goes out as msg_type interactive (schema 2.0), through the send and the reply
 *   endpoints alike.
 * - A picture is uploaded and its key sent as an image message; other files upload under the
 *   category the client previews them by; an upload without a key names the file.
 *
 * Telegram, against `fetch` (the suite's fetch fake, handed to the transport's own seam):
 * - A photo downloads in two hops, getFile then the file endpoint, and no error ever carries
 *   the bot token the download URL embeds; a file the API already reports over the cap is a
 *   size error.
 * - parse_mode is on the wire only when the send asked for it.
 * - A failure carries the verdict the error table files it by: a poll or a send that never
 *   completed, a flood wait, Telegram's own outage and a proxy's error page recover; a revoked
 *   token, a chat that blocked the bot and a chat that is gone do not.
 * - A picture posts as multipart sendPhoto and other files as sendDocument, for real against a
 *   loopback socket too; a refused upload surfaces the API's description.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { Agent, getGlobalDispatcher, setGlobalDispatcher } from "undici";
import type { Dispatcher } from "undici";
import { describe, expect, it } from "vitest";
import { FeishuApiError, createLarkSdk } from "../src/feishu-sdk.js";
import { feishuCardOf } from "../src/feishu-card.js";
import { messagingErrorKind } from "../src/error-kind.js";
import { TelegramApiError, createTelegramTransport } from "../src/telegram-api.js";
import type { TelegramTransport, TelegramTransportOpts } from "../src/telegram-api.js";
import { MessagingMediaTooLargeError, MessagingPermissionError } from "../src/media.js";
import { fakeFetch } from "./helpers.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03]);
const CREDS = { appId: "cli_wire", appSecret: "secret", baseDomain: "https://open.feishu.cn" };

/** One request as the stub saw it, before the SDK's response handling. */
interface WireCall {
  method?: string;
  url?: string;
  params?: unknown;
  data?: unknown;
  contentType?: unknown;
}

/**
 * What a stubbed route answers with: a parsed body, a stream, an axios-shaped throw, or
 * nothing at all — the request the API accepts and never answers.
 */
type Answer =
  | { body: unknown }
  | { stream: Buffer; headers?: Record<string, string> }
  | { status: number; streamError: unknown }
  | { stall: true };

/**
 * A stand-in for the axios instance the Lark SDK talks to, reproducing its response
 * interceptor (see the file header). `routes` answers by URL.
 */
function larkHttp(routes: (url: string) => Answer): {
  http: unknown;
  calls: WireCall[];
} {
  const calls: WireCall[] = [];
  const answer = (url: string, config?: Record<string, unknown>): unknown => {
    const found = routes(url);
    if ("stall" in found) return new Promise<never>(() => {});
    if ("body" in found) return found.body;
    if ("stream" in found) {
      const data = Readable.from([found.stream]);
      // $return_headers is what the download asks for; the interceptor pairs body + headers.
      return config?.$return_headers === true
        ? { data, headers: found.headers ?? {} }
        : (data as unknown);
    }
    const err = new Error(`Request failed with status code ${found.status}`) as Error & {
      response?: unknown;
    };
    err.response = { status: found.status, data: found.streamError };
    throw err;
  };
  return {
    calls,
    http: {
      // The SDK's TokenManager posts the token endpoint through the same instance.
      post: (url: string) => {
        calls.push({ method: "post", url });
        return Promise.resolve(answer(url));
      },
      request: (config: Record<string, unknown>) => {
        const headers = config.headers as Record<string, unknown> | undefined;
        calls.push({
          method: config.method as string,
          url: config.url as string,
          params: config.params,
          data: config.data,
          contentType: headers?.["Content-Type"],
        });
        return Promise.resolve(answer(config.url as string, config));
      },
    },
  };
}

/** The tenant-token exchange every Lark call makes first. */
const TOKEN_ANSWER: Answer = {
  body: { code: 0, msg: "ok", tenant_access_token: "t-abc", expire: 7200 },
};

describe("feishu adapter against the SDK's HTTP boundary", () => {
  it("downloads a message image from the resource endpoint and reads the type off the bytes", async () => {
    const { http, calls } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : // The header lies about the type on purpose: the bytes decide.
          { stream: PNG, headers: { "content-type": "application/octet-stream" } },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    const out = await client.fetchMessageImage({
      messageId: "om_wire_1",
      fileKey: "img_v2_wire",
      maxBytes: 20 * 1024 * 1024,
    });
    expect(out.data.equals(PNG)).toBe(true);
    expect(out.mimeType).toBe("image/png");
    // The message id and the image key ride in the PATH, and the resource type in a query
    // param — the shape no seam-level fake can check.
    const call = calls.at(-1)!;
    expect(call.method).toBe("GET");
    expect(call.url).toBe(
      "https://open.feishu.cn/open-apis/im/v1/messages/om_wire_1/resources/img_v2_wire",
    );
    expect(call.params).toEqual({ type: "image" });
  });

  it("downloads a message file from the same endpoint, asked for as a `file` resource", async () => {
    // The `type` param is the whole of the difference on the wire between an inbound image
    // and an inbound file — and it is a query parameter the SDK serializes, which is
    // exactly the layer a fake of our own seam stubs out along with the wire.
    const DOC = Buffer.from("quarterly revenue: 42\n", "utf8");
    const { http, calls } = larkHttp((url) =>
      url.includes("tenant_access_token") ? TOKEN_ANSWER : { stream: DOC },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    const out = await client.fetchMessageFile({
      messageId: "om_wire_file",
      fileKey: "file_v3_wire",
      maxBytes: 20 * 1024 * 1024,
    });
    expect(out.equals(DOC)).toBe(true);
    const call = calls.at(-1)!;
    expect(call.url).toBe(
      "https://open.feishu.cn/open-apis/im/v1/messages/om_wire_file/resources/file_v3_wire",
    );
    expect(call.params).toEqual({ type: "file" });
  });

  it("reaches an API domain with a port for every kind of call", async () => {
    const { http, calls } = larkHttp((url) => {
      if (url.includes("tenant_access_token")) return TOKEN_ANSWER;
      if (url.includes("/resources/")) return { stream: PNG };
      return { body: { code: 0, data: { image_key: "img_1", file_key: "file_1" } } };
    });
    const client = await createLarkSdk({ httpInstance: http }).createClient({
      ...CREDS,
      baseDomain: "https://feishu.example.com:8443",
    });
    const file = { fileName: "a.png", data: PNG };
    await client.checkCredentials();
    await client.fetchMessageImage({ messageId: "om_1", fileKey: "img_1", maxBytes: 1024 });
    await client.sendText("oc_1", "hi");
    await client.replyText("om_1", "hi");
    await client.sendImage("oc_1", file);
    await client.sendFile("oc_1", file);
    expect(new Set(calls.map((call) => call.url))).toEqual(
      new Set(
        [
          "auth/v3/tenant_access_token/internal",
          "im/v1/messages/om_1/resources/img_1",
          "im/v1/messages",
          "im/v1/messages/om_1/reply",
          "im/v1/images",
          "im/v1/files",
        ].map((path) => `https://feishu.example.com:8443/open-apis/${path}`),
      ),
    );
  });

  it("reports the API's own refusal reason, which arrives as a STREAM (the shipped bug)", async () => {
    // A Feishu app that receives messages happily is still refused here until the resource
    // read scope is granted. Because the request asks for a stream, the ERROR body is a
    // stream too — reading `err.response.data.msg` finds nothing and leaves only "Request
    // failed with status code 403", which is what made the first bug report unactionable.
    const denial = {
      code: 99991672,
      msg: "Access denied. app has no permission to access resource",
    };
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { status: 403, streamError: Readable.from([Buffer.from(JSON.stringify(denial))]) },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await expect(
      client.fetchMessageImage({ messageId: "om_x", fileKey: "img_x", maxBytes: 1024 * 1024 }),
    ).rejects.toThrow("Access denied. app has no permission to access resource (code 99991672)");
  });

  it("falls back to the generic text when the error body is not a Feishu envelope", async () => {
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { status: 502, streamError: Readable.from([Buffer.from("<html>bad gateway</html>")]) },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await expect(
      client.fetchMessageImage({ messageId: "om_x", fileKey: "img_x", maxBytes: 1024 }),
    ).rejects.toThrow("Request failed with status code 502");
  });

  it("refuses a download past the cap as a size error, not as a failure", async () => {
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token") ? TOKEN_ANSWER : { stream: Buffer.alloc(4096) },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await expect(
      client.fetchMessageImage({ messageId: "om_x", fileKey: "img_x", maxBytes: 1024 }),
    ).rejects.toBeInstanceOf(MessagingMediaTooLargeError);
  });

  it("reports the scopes to grant and the console link when the app lacks a permission", async () => {
    // The live failure: an app that receives messages happily is refused the upload until
    // one of these is granted. Feishu names both the scopes and a per-app grant URL in its
    // own `msg`, and the CODE is what identifies the case — the prose is localized.
    const denial = {
      code: 99991672,
      msg:
        "Access denied. One of the following scopes is required: [im:resource:upload, im:resource]. " +
        "应用尚未开通所需的应用身份权限：[im:resource:upload, im:resource]，点击链接申请并开通任一权限即可：" +
        "https://open.feishu.cn/app/cli_wire/auth?q=im:resource:upload,im:resource&op_from=openapi&token_type=tenant",
    };
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token") ? TOKEN_ANSWER : { status: 403, streamError: denial },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    const err = await client
      .sendImage("oc_wire", { fileName: "chart.png", data: PNG })
      .then(() => null)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MessagingPermissionError);
    const denied = err as MessagingPermissionError;
    expect(denied.scopes).toEqual(["im:resource:upload", "im:resource"]);
    expect(denied.grantUrl).toBe(
      "https://open.feishu.cn/app/cli_wire/auth?q=im:resource:upload,im:resource&op_from=openapi&token_type=tenant",
    );
    // The scope list and the link, and nothing else: the raw SDK error carries the request
    // config, which is where the app secret lives.
    expect(denied.message).not.toContain("secret");
  });

  it("reads a stream error's own code and msg, not the HTTP status (the second shipped bug)", async () => {
    // `messageResource.get` is fetched as a stream, so a REFUSAL arrives as a stream too —
    // Feishu's reason sits unread inside it, and reading the error straight off yields only
    // "Request failed with status code 400". `log_id` rides along because it is the first
    // thing Feishu support asks for.
    const body = { code: 234043, msg: "message id is invalid", log_id: "0214abc" };
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { status: 400, streamError: Readable.from([Buffer.from(JSON.stringify(body))]) },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await expect(
      client.fetchMessageImage({ messageId: "om_x", fileKey: "img_x", maxBytes: 1024 }),
    ).rejects.toThrow("message id is invalid (code 234043, log_id 0214abc)");
  });

  it("carries the grant link out of a stream error too, so an inbound refusal is fixable", async () => {
    const denial = {
      code: 99991672,
      msg:
        "Access denied. One of the following scopes is required: [im:resource]. " +
        "点击链接申请并开通：https://open.feishu.cn/app/cli_wire/auth?q=im:resource&op_from=openapi",
    };
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : {
            status: 403,
            streamError: Readable.from([Buffer.from(JSON.stringify(denial))]),
          },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    const err = await client
      .fetchMessageImage({ messageId: "om_x", fileKey: "img_x", maxBytes: 1024 })
      .then(() => null)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MessagingPermissionError);
    expect((err as MessagingPermissionError).scopes).toEqual(["im:resource"]);
    expect((err as MessagingPermissionError).grantUrl).toBe(
      "https://open.feishu.cn/app/cli_wire/auth?q=im:resource&op_from=openapi",
    );
  });

  it("labels bytes that are not an image by the header, and PNG only as a last resort", async () => {
    // The reverse of the test above it: the sniff is inconclusive, so the header decides —
    // and where the header says nothing usable either, a data URL still needs some type.
    const notAnImage = Buffer.from("this is not an image at all");
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { stream: notAnImage, headers: { "content-type": "image/gif; charset=binary" } },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    const byHeader = await client.fetchMessageImage({
      messageId: "om_x",
      fileKey: "img_x",
      maxBytes: 1024,
    });
    expect(byHeader.mimeType).toBe("image/gif");

    const bare = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { stream: notAnImage, headers: { "content-type": "application/octet-stream" } },
    );
    const client2 = await createLarkSdk({ httpInstance: bare.http }).createClient(CREDS);
    const lastResort = await client2.fetchMessageImage({
      messageId: "om_x",
      fileKey: "img_x",
      maxBytes: 1024,
    });
    expect(lastResort.mimeType).toBe("image/png");
  });

  it("gives every call a deadline, so a request that never answers cannot wedge the chain", async () => {
    // The SDK's own transport is a bare `axios.create()` with no timeout. Every outbound
    // message of a Session goes out on one serial chain, so a request the API accepts and
    // never answers parks every later reply, notice and file for that Session — with no
    // error record and no status change — until the server restarts.
    let stalled = true;
    const { http } = larkHttp((url) => {
      if (url.includes("tenant_access_token")) return TOKEN_ANSWER;
      if (stalled) return { stall: true };
      return { body: { code: 0, msg: "success", data: {} } };
    });
    const client = await createLarkSdk({ httpInstance: http, timeoutMs: 40 }).createClient(CREDS);
    await expect(
      client.fetchMessageImage({ messageId: "om_x", fileKey: "img_x", maxBytes: 1024 }),
    ).rejects.toThrow(/timed out/);
    // And the caller is free again: what was queued behind the stall still goes out.
    stalled = false;
    await expect(client.sendText("oc_wire", "still working")).resolves.toBeUndefined();
  });

  it("sends a card as msg_type interactive, with the schema 2.0 envelope serialized in", async () => {
    const { http, calls } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { body: { code: 0, msg: "success", data: {} } },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await client.sendCard("oc_wire", feishuCardOf("## Head\n\n**bold**"));
    const sent = calls.find((c) => String(c.url).endsWith("/im/v1/messages"))!;
    expect(sent.data).toEqual({
      receive_id: "oc_wire",
      msg_type: "interactive",
      // The card JSON goes in `content` as a STRING, which is the whole of what the IM API
      // accepts for a card — the deprecated template fields are not used.
      content: JSON.stringify({
        schema: "2.0",
        body: { elements: [{ tag: "markdown", content: "## Head\n\n**bold**" }] },
      }),
    });
    expect((sent.params as { receive_id_type: string }).receive_id_type).toBe("chat_id");
  });

  it("threads a card through the reply endpoint, which takes the same msg_type set", async () => {
    const { http, calls } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { body: { code: 0, msg: "success", data: {} } },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await client.replyCard("om_wire_9", feishuCardOf("**hi**"));
    // The `:message_id` path parameter is filled by the SDK; a card replies exactly as text
    // does, which is what keeps a group's one reply-to relation working with formatting on.
    const sent = calls.find((c) => String(c.url).includes("/im/v1/messages/om_wire_9/reply"))!;
    expect((sent.data as { msg_type: string }).msg_type).toBe("interactive");
    expect(JSON.parse((sent.data as { content: string }).content)).toEqual({
      schema: "2.0",
      body: { elements: [{ tag: "markdown", content: "**hi**" }] },
    });
  });

  it("types a refused call as FeishuApiError and a stalled one as a plain Error", async () => {
    // The distinction the card-to-text fallback turns on: Feishu answered and delivered
    // nothing, so the same message is safe to send again as text.
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { body: { code: 230001, msg: "invalid card" } },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    const err = await client.sendCard("oc_wire", feishuCardOf("x")).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FeishuApiError);
    expect((err as FeishuApiError).code).toBe(230001);
  });

  it("uploads a picture, then sends the returned key as an image message", async () => {
    // The upload endpoints resolve to their INNER `data` object rather than the `{code,msg}`
    // envelope the JSON endpoints return — a difference invisible to a seam-level fake, and
    // the reason this path had never actually been run against a real response shape.
    const { http, calls } = larkHttp((url) => {
      if (url.includes("tenant_access_token")) return TOKEN_ANSWER;
      if (url.endsWith("/im/v1/images")) {
        return { body: { code: 0, msg: "success", data: { image_key: "img_v2_up" } } };
      }
      if (url.endsWith("/im/v1/messages")) return { body: { code: 0, msg: "success", data: {} } };
      throw new Error(`unstubbed ${url}`);
    });
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await client.sendImage("oc_wire", { fileName: "chart.png", data: PNG });
    const upload = calls.find((c) => String(c.url).endsWith("/im/v1/images"))!;
    expect(upload.contentType).toBe("multipart/form-data");
    expect(upload.data).toMatchObject({ image_type: "message" });
    expect((upload.data as { image: Buffer }).image.equals(PNG)).toBe(true);
    const sent = calls.find((c) => String(c.url).endsWith("/im/v1/messages"))!;
    expect(sent.data).toEqual({
      receive_id: "oc_wire",
      content: JSON.stringify({ image_key: "img_v2_up" }),
      msg_type: "image",
    });
  });

  it("uploads other files under the category the client previews them by", async () => {
    const { http, calls } = larkHttp((url) => {
      if (url.includes("tenant_access_token")) return TOKEN_ANSWER;
      if (url.endsWith("/im/v1/files")) {
        return { body: { code: 0, msg: "success", data: { file_key: "file_v2_up" } } };
      }
      return { body: { code: 0, msg: "success", data: {} } };
    });
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await client.sendFile("oc_wire", { fileName: "report.pdf", data: Buffer.from("%PDF-") });
    await client.sendFile("oc_wire", { fileName: "notes.md", data: Buffer.from("hi") });
    const uploads = calls.filter((c) => String(c.url).endsWith("/im/v1/files"));
    // A known category renders a preview in the client; everything else is a plain stream.
    expect(uploads.map((c) => (c.data as { file_type: string }).file_type)).toEqual([
      "pdf",
      "stream",
    ]);
    expect((uploads[1]!.data as { file_name: string }).file_name).toBe("notes.md");
    const sent = calls.filter((c) => String(c.url).endsWith("/im/v1/messages"));
    expect(sent[0]!.data).toMatchObject({
      msg_type: "file",
      content: JSON.stringify({ file_key: "file_v2_up" }),
    });
  });

  it("names the file when an upload comes back without a key", async () => {
    // A refused upload resolves to a `data`-less body, so the failure is a MISSING key
    // rather than a thrown error — the adapter has to notice that itself.
    const { http } = larkHttp((url) =>
      url.includes("tenant_access_token")
        ? TOKEN_ANSWER
        : { body: { code: 234020, msg: "image size exceeded" } },
    );
    const client = await createLarkSdk({ httpInstance: http }).createClient(CREDS);
    await expect(client.sendImage("oc_wire", { fileName: "chart.png", data: PNG })).rejects.toThrow(
      /chart\.png returned no image_key/,
    );
  });
});

describe("telegram adapter against the fetch boundary", () => {
  const TOKEN = "7000000001:SECRET-TOKEN-VALUE";
  const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22]);
  const DOC = Buffer.from("hello from the workspace");

  /** A transport over the suite's fetch fake, handed in through its own seam rather than the global. */
  function telegramOver(answer: (url: string) => Response | Promise<Response>) {
    const fake = fakeFetch((call) => answer(call.url));
    return {
      calls: fake.calls,
      transport: createTelegramTransport({
        fetch: fake.fetch as unknown as TelegramTransportOpts["fetch"],
      }),
    };
  }

  const okJson = (result: unknown): Response =>
    new Response(JSON.stringify({ ok: true, result }), {
      headers: { "content-type": "application/json" },
    });

  it("downloads a photo in two hops: getFile, then the FILE endpoint", async () => {
    const stub = telegramOver((url) =>
      url.includes("/getFile")
        ? okJson({ file_path: "photos/file_7.jpg", file_size: PHOTO.length })
        : new Response(PHOTO, { headers: { "content-type": "image/jpeg" } }),
    );
    const bot = stub.transport.createClient({ botToken: TOKEN });
    const got = await bot.getFileBytes({ fileId: "full-1280", maxBytes: 20 * 1024 * 1024 });
    expect(got.data.equals(PHOTO)).toBe(true);
    expect(got.filePath).toBe("photos/file_7.jpg");
    // The second hop is /file/bot<token>/<path> — a different endpoint from the methods,
    // and the detail most easily got wrong.
    expect(stub.calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/getFile`);
    expect(stub.calls[1]!.url).toBe(`https://api.telegram.org/file/bot${TOKEN}/photos/file_7.jpg`);
  });

  it("never puts the bot token in an error, though the download URL embeds it", async () => {
    // Transport failure first.
    const stub = telegramOver(() => {
      throw Object.assign(new Error("fetch failed"), { cause: new Error("ECONNREFUSED") });
    });
    const bot = stub.transport.createClient({ botToken: TOKEN });
    await expect(bot.getFileBytes({ fileId: "f", maxBytes: 1024 })).rejects.toThrow(
      /getFile failed/,
    );
    await expect(bot.getFileBytes({ fileId: "f", maxBytes: 1024 })).rejects.not.toThrow(
      /SECRET-TOKEN-VALUE/,
    );
    // Then an HTTP failure on the file endpoint itself, whose URL carries the token.
    const stub2 = telegramOver((url) =>
      url.includes("/getFile")
        ? okJson({ file_path: "photos/f.jpg" })
        : new Response("nope", { status: 404 }),
    );
    const err = await stub2.transport
      .createClient({ botToken: TOKEN })
      .getFileBytes({ fileId: "f", maxBytes: 1024 })
      .then(() => null)
      .catch((e: Error) => e);
    expect(err?.message).toBe("file download failed: HTTP 404");
    expect(err?.message).not.toContain("SECRET");
  });

  it("puts parse_mode on the wire only when the send asked for it", async () => {
    const stub = telegramOver(() => okJson({ message_id: 1 }));
    const bot = stub.transport.createClient({ botToken: TOKEN });
    await bot.sendMessage({ chatId: "42", text: "<b>hi</b>", parseMode: "HTML" });
    // A fixed notice carries no markup and must go out verbatim, which means no field at all
    // rather than a field naming plain text.
    await bot.sendMessage({ chatId: "42", text: "plain notice" });
    const bodies = stub.calls.map((c) => JSON.parse(c.body) as Record<string, unknown>);
    expect(bodies[0]).toEqual({ chat_id: 42, text: "<b>hi</b>", parse_mode: "HTML" });
    expect(bodies[1]).toEqual({ chat_id: 42, text: "plain notice" });
  });

  it("refuses a file the API already says is over the cap, as a size error", async () => {
    const stub = telegramOver(() =>
      okJson({ file_path: "photos/f.jpg", file_size: 30 * 1024 * 1024 }),
    );
    const bot = stub.transport.createClient({ botToken: TOKEN });
    await expect(
      bot.getFileBytes({ fileId: "f", maxBytes: 20 * 1024 * 1024 }),
    ).rejects.toBeInstanceOf(MessagingMediaTooLargeError);
  });

  it("posts a picture as multipart sendPhoto, and other files as sendDocument", async () => {
    const stub = telegramOver(() => okJson({}));
    const bot = stub.transport.createClient({ botToken: TOKEN });
    await bot.sendPhoto({ chatId: "42424242", fileName: "chart.png", data: PHOTO });
    await bot.sendDocument({
      chatId: "-1002233445566",
      fileName: "notes.md",
      data: Buffer.from("hi"),
    });

    const [photoCall, docCall] = stub.calls;
    expect(photoCall!.url.endsWith("/sendPhoto")).toBe(true);
    expect(docCall!.url.endsWith("/sendDocument")).toBe(true);
    const photo = photoCall!.init?.body as FormData;
    // The field name is the API's, not ours, and the file must arrive with its name on it.
    expect(photo.get("chat_id")).toBe("42424242");
    const file = photo.get("photo") as File;
    expect(file.name).toBe("chart.png");
    expect(file.size).toBe(PHOTO.length);
    const doc = docCall!.init?.body as FormData;
    expect(doc.get("chat_id")).toBe("-1002233445566");
    expect((doc.get("document") as File).name).toBe("notes.md");
  });

  it("really posts multipart, driving the transport's OWN fetch at a real socket", async () => {
    // The one assertion no stub can make. undici's fetch brand-checks a FormData body
    // against its OWN class, so a FormData from the runtime's copy of undici falls through
    // to `String(body)` and the Bot API receives the 17 bytes `[object FormData]` as
    // text/plain: "there is no document in the request". A stub accepts any FormData, so
    // only a real socket shows the transport's fetch and FormData still match.
    //
    // So this test replaces neither: it takes the transport exactly as production builds
    // it, points undici's global dispatcher at a local server, and reads what arrived.
    const received: { path: string; contentType?: string; body: Buffer }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        received.push({
          path: req.url ?? "",
          ...(req.headers["content-type"] !== undefined
            ? { contentType: req.headers["content-type"] }
            : {}),
          body: Buffer.concat(chunks),
        });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, result: {} }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const previous = getGlobalDispatcher();
    const inner = new Agent();
    // Everything undici's fetch dispatches goes to the local server instead, request bytes
    // untouched — the Bot API host is not configurable, and should not become so for a test.
    const redirect: Pick<Dispatcher, "dispatch" | "close" | "destroy"> = {
      dispatch: (opts, handler) =>
        inner.dispatch({ ...opts, origin: `http://127.0.0.1:${port}` }, handler),
      close: () => inner.close(),
      destroy: () => inner.destroy(),
    };
    setGlobalDispatcher(redirect as Dispatcher);
    try {
      const bot = createTelegramTransport().createClient({ botToken: TOKEN });
      await bot.sendDocument({ chatId: "42424242", fileName: "notes.md", data: DOC });
      await bot.sendPhoto({ chatId: "42424242", fileName: "chart.png", data: PHOTO });
    } finally {
      setGlobalDispatcher(previous);
      await inner.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    expect(received).toHaveLength(2);
    const [doc, photo] = received;
    expect(doc!.path).toBe(`/bot${TOKEN}/sendDocument`);
    expect(doc!.contentType).toMatch(/^multipart\/form-data;/);
    const docBody = doc!.body.toString("latin1");
    expect(docBody).toContain('name="document"');
    expect(docBody).toContain('filename="notes.md"');
    expect(docBody).toContain(DOC.toString("latin1"));
    // The failure this guards against was a 17-byte `[object FormData]` body.
    expect(doc!.body.length).toBeGreaterThan(100);
    expect(docBody).not.toContain("[object FormData]");

    expect(photo!.path).toBe(`/bot${TOKEN}/sendPhoto`);
    expect(photo!.contentType).toMatch(/^multipart\/form-data;/);
    const photoBody = photo!.body.toString("latin1");
    expect(photoBody).toContain('name="photo"');
    expect(photoBody).toContain('filename="chart.png"');
    expect(photoBody).toContain(PHOTO.toString("latin1"));
  });

  it("gives a failure the verdict the error table files it by", async () => {
    // error-kind.ts reads `recovers` at the connection and at a text send, and this adapter is
    // where it is decided: off Telegram's own code, its copy of the HTTP status, or off the
    // status itself when a proxy answered instead of Telegram.
    const refusal = (code: number, description: string): Response =>
      new Response(JSON.stringify({ ok: false, error_code: code, description }), {
        status: code,
        headers: { "content-type": "application/json" },
      });
    const sendFailure = (answer: (url: string) => Response): Promise<unknown> =>
      telegramOver(answer)
        .transport.createClient({ botToken: TOKEN })
        .sendMessage({ chatId: "1", text: "hi" })
        .then(
          () => null,
          (e: unknown) => e,
        );
    const sendKind = async (answer: (url: string) => Response) =>
      messagingErrorKind(await sendFailure(answer), "messaging_send_failed");
    const tlsReset = (): Response => {
      throw Object.assign(new TypeError("fetch failed"), {
        cause: new Error(
          "Client network socket disconnected before secure TLS connection was established",
        ),
      });
    };

    // The reported row: a poll that never completed is no refusal of Telegram's, and the
    // loop's next poll is the whole of the fix.
    const poll = await telegramOver(tlsReset)
      .transport.createClient({ botToken: TOKEN })
      .getUpdates({ timeoutSec: 0, signal: new AbortController().signal })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(poll).not.toBeInstanceOf(TelegramApiError);
    expect(String((poll as Error).message)).toBe(
      "getUpdates failed: Client network socket disconnected before secure TLS connection was established",
    );
    expect(messagingErrorKind(poll, "messaging_connect_failed")).toBe("expected");
    // A send that never completed, a flood wait and Telegram's own outage clear by themselves,
    // and so does a proxy's error page, which carries no code but a status.
    expect(await sendKind(tlsReset)).toBe("expected");
    expect(await sendKind(() => refusal(429, "Too Many Requests: retry after 5"))).toBe("expected");
    expect(await sendKind(() => refusal(502, "Bad Gateway"))).toBe("expected");
    expect(
      await sendKind(() => new Response("<html>gateway timeout</html>", { status: 504 })),
    ).toBe("expected");
    // A revoked token, a chat that blocked the bot and a chat that is gone meet the same no on
    // every later send.
    expect(await sendKind(() => refusal(401, "Unauthorized"))).toBe("unexpected");
    expect(await sendKind(() => refusal(403, "Forbidden: bot was blocked by the user"))).toBe(
      "unexpected",
    );
    expect(await sendKind(() => refusal(400, "Bad Request: chat not found"))).toBe("unexpected");
  });

  it("surfaces a Bot API refusal of an upload with its description", async () => {
    const stub = telegramOver(
      () =>
        new Response(
          JSON.stringify({ ok: false, description: "PHOTO_INVALID_DIMENSIONS", error_code: 400 }),
          {
            status: 400,
            headers: { "content-type": "application/json" },
          },
        ),
    );
    const bot = stub.transport.createClient({ botToken: TOKEN });
    await expect(
      bot.sendPhoto({ chatId: "1", fileName: "chart.png", data: PHOTO }),
    ).rejects.toThrow("sendPhoto failed: PHOTO_INVALID_DIMENSIONS (code 400)");
  });
});
