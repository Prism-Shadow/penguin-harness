/**
 * The Feishu open platform, as far as a bot in one direct chat needs it: a server on localhost
 * that speaks the platform's own wire format to the connector's real SDK. A bot reaches it by its
 * "API domain", the field a Lark tenant fills in.
 *
 *   POST /open-apis/auth/v3/tenant_access_token/internal   app id and secret for a token
 *   GET  /open-apis/bot/v3/info                            the bot's own open id
 *   POST /callback/ws/endpoint                             where the event connection is opened
 *   GET  /open-apis/im/v1/messages/<id>/resources/<key>    a picture a person sent
 *   POST /open-apis/im/v1/images, /open-apis/im/v1/files   uploads, multipart
 *   POST /open-apis/im/v1/messages                         a message of the bot
 *
 * Events travel as protobuf frames over the WebSocket, `pbbp2.Frame` in the SDK. Every call but
 * the first and third is refused without the token.
 */
import { randomUUID } from "node:crypto";
import http from "node:http";
import { WebSocketServer } from "ws";

const varint = (value) => {
  const bytes = [];
  for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) | 128);
  return Buffer.from([...bytes, value]);
};
const numberField = (id, value) => Buffer.concat([varint(id << 3), varint(value)]);
const bytesField = (id, value) => {
  const data = Buffer.from(value);
  return Buffer.concat([varint((id << 3) | 2), varint(data.length), data]);
};

/** A data frame carrying one event: SeqID, LogID, service, method, headers, payload. */
function eventFrame(event) {
  const id = randomUUID();
  const headers = { type: "event", message_id: id, sum: "1", seq: "0", trace_id: id };
  return Buffer.concat([
    ...[1, 1, 1, 1].map((value, at) => numberField(at + 1, value)),
    ...Object.entries(headers).map(([key, value]) =>
      bytesField(5, Buffer.concat([bytesField(1, key), bytesField(2, value)])),
    ),
    bytesField(8, JSON.stringify(event)),
  ]);
}

/**
 * The parts of a multipart body by name, as bytes. The SDK sends a picture without a file name,
 * which Node's FormData would read as text.
 */
function partsOf(body, contentType) {
  const boundary = `--${/boundary=(.+)$/.exec(contentType)[1]}`;
  const parts = body.toString("latin1").split(boundary).slice(1, -1);
  return Object.fromEntries(
    parts.map((part) => {
      const head = part.indexOf("\r\n\r\n");
      const name = /name="([^"]+)"/.exec(part.slice(0, head))[1];
      return [name, Buffer.from(part.slice(head + 4, -2), "latin1")];
    }),
  );
}

/** The words of a message the bot sent: a text bubble's, or those of a card's Markdown. */
function wordsOf({ msg_type: type, content }) {
  const body = JSON.parse(content);
  if (type === "text") return body.text;
  return (body.body?.elements ?? []).map((element) => element.content ?? "").join("\n");
}

/**
 * Starts the platform with one app. `sent` lists what the bot sent, as `{ type, text }` or
 * `{ type, name, data }`; `say(text, picture)` is the person writing to the bot.
 */
export async function startFeishu({ appId, appSecret }) {
  const token = `t-${randomUUID()}`;
  const chatId = `oc_${randomUUID().replaceAll("-", "")}`;
  const pictures = new Map();
  const uploads = new Map();
  const sent = [];

  const answer = (req, url, body) => {
    const json = () => JSON.parse(body.toString("utf8"));
    const ok = (data) => ({ code: 0, msg: "success", data });
    if (url.pathname === "/open-apis/auth/v3/tenant_access_token/internal") {
      const { app_id, app_secret } = json();
      return app_id === appId && app_secret === appSecret
        ? { code: 0, msg: "ok", tenant_access_token: token, expire: 7200 }
        : { code: 10014, msg: "app secret invalid" };
    }
    if (url.pathname === "/callback/ws/endpoint") {
      const { AppID, AppSecret } = json();
      if (AppID !== appId || AppSecret !== appSecret) return { code: 514, msg: "auth failed" };
      return ok({
        URL: `ws://${req.headers.host}/ws?device_id=1&service_id=1`,
        ClientConfig: {
          ReconnectCount: -1,
          ReconnectInterval: 120,
          ReconnectNonce: 30,
          PingInterval: 120,
        },
      });
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      return { code: 99991663, msg: "Invalid access token for authorization." };
    }
    if (url.pathname === "/open-apis/bot/v3/info") {
      return { code: 0, msg: "ok", bot: { app_name: "Picture robot", open_id: "ou_robot" } };
    }
    const resource = /^\/open-apis\/im\/v1\/messages\/[^/]+\/resources\/([^/]+)$/.exec(
      url.pathname,
    );
    if (resource !== null) return pictures.get(resource[1]);
    const upload = /^\/open-apis\/im\/v1\/(image|file)s$/.exec(url.pathname)?.[1];
    if (upload !== undefined) {
      const form = partsOf(body, req.headers["content-type"]);
      const key = `${upload}_${randomUUID()}`;
      uploads.set(key, { name: form.file_name?.toString("utf8"), data: form[upload] });
      return ok({ [`${upload}_key`]: key });
    }
    if (url.pathname === "/open-apis/im/v1/messages") {
      const message = json();
      if (message.receive_id !== chatId) return { code: 230002, msg: "Bot/User NOT in the chat." };
      const type = message.msg_type;
      if (type === "image" || type === "file") {
        sent.push({ type, ...uploads.get(JSON.parse(message.content)[`${type}_key`]) });
      } else sent.push({ type, text: wordsOf(message) });
      return ok({ message_id: `om_${randomUUID()}` });
    }
    return { code: 99991400, msg: `not played here: ${req.method} ${url.pathname}` };
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const out = answer(req, new URL(req.url, "http://feishu"), Buffer.concat(chunks));
    if (Buffer.isBuffer(out)) return res.writeHead(200, { "content-type": "image/png" }).end(out);
    // The platform refuses with an HTTP error and its own code in the body.
    res.writeHead(out.code === 0 ? 200 : 400, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  });
  const events = new WebSocketServer({ server });
  await new Promise((resolve) => {
    server.listen(Number(process.env.JOURNEY_PORT ?? 0), "127.0.0.1", resolve);
  });

  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    sent,
    /** A person writes to the bot. With a picture it is a `post`, as Feishu's composer sends both. */
    say(text, picture) {
      const paragraphs = [[{ tag: "text", text, style: [] }]];
      if (picture !== undefined) {
        const key = `img_${randomUUID()}`;
        pictures.set(key, picture);
        paragraphs.unshift([{ tag: "img", image_key: key, width: 320, height: 240 }]);
      }
      const now = String(Date.now());
      const frame = eventFrame({
        schema: "2.0",
        header: {
          event_id: randomUUID(),
          event_type: "im.message.receive_v1",
          create_time: now,
          token: "",
          app_id: appId,
          tenant_key: "tenant",
        },
        event: {
          sender: { sender_id: { open_id: "ou_person" }, sender_type: "user" },
          message: {
            message_id: `om_${randomUUID()}`,
            create_time: now,
            chat_id: chatId,
            chat_type: "p2p",
            message_type: picture === undefined ? "text" : "post",
            content: JSON.stringify(
              picture === undefined ? { text } : { title: "", content: paragraphs },
            ),
          },
        },
      });
      for (const client of events.clients) client.send(frame);
    },
    async close() {
      for (const client of events.clients) client.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
