/**
 * The API socket protocol (PRFC-0011), served by the platform over a socket the runtime's
 * terminal-stream seam handed over (socket/ref.ts says how it gets here).
 *
 * The socket is a second TRANSPORT of the same API: every `call` frame becomes a Request
 * and goes through the platform app's own routes — the same ones the HTTP seam dispatches
 * into — and the Response comes back as frames. So this module knows no endpoint:
 * authorization, validation and error shapes are the endpoint's own, byte for byte what
 * HTTP answers, and a pushed route needs nothing here.
 *
 * Identity is settled before this runs: the runtime authenticated the handshake cookie and
 * handed over a reference naming that user, so the `fetch` handed in is already bound to them
 * (Http.fetchAs) — no credential travels with a frame, and there is nothing in a frame to
 * forge.
 *
 * Calls start in the order they arrive, except that one asking for an event stream starts ahead
 * of the others: a page that opens a conversation sends its history and some ten smaller reads in
 * one packet, and the history is what the reader waits for (see `start`).
 *
 * A call that asks for an event stream is answered directly: its route sends the stream to
 * the call's own answer (stream-answer.ts) — a start frame, one frame per event, an end —
 * with no HTTP Response in between. A route that answers a Response instead — an auth
 * refusal, a machine's non-streaming answer — leaves the answer untouched, and that Response
 * is framed like any call's. A cancel frame, the socket closing, or the client lagging past
 * HIGH_WATER aborts the Request, which is how the endpoint's own subscription is released. A
 * cancel names itself (given-up.ts): a message that no run has begun with by then is not sent.
 * Sign-in and the upgrade channel answer 421 — a cookie cannot be set on a socket answer,
 * and a push must not ride the transport it replaces — as does anything the platform
 * declines: the client makes those calls over HTTP instead.
 */
import type { WebSocket } from "ws";
import { API_SOCKET_PATH, sessionKindPath } from "../api/types.js";
import { declined } from "../hmr/hono-seam.js";
import {
  CALL_HEADERS,
  CREDIT_FLOW,
  parseClientFrame,
} from "@prismshadow/penguin-library-http/socket-frames";
import type { CallFrame, ServerFrame } from "@prismshadow/penguin-library-http/socket-frames";
import { CallGivenUp, GIVEN_UP_HEADER } from "@prismshadow/penguin-library-http/given-up";
import { StreamAnswer } from "@prismshadow/penguin-library-http/socket-stream-answer";
import { HEARTBEAT_MS } from "@prismshadow/penguin-library-http/heartbeat";

/** Same cadence as the SSE heartbeat: a peer that answers no ping within two beats is gone. */
export { HEARTBEAT_MS };
/** A client this far behind on a stream is fast-forwarded (its stream ends with reason "lagging") rather than buffered without bound. */
export const HIGH_WATER_BYTES = 4 * 1024 * 1024;

/** Made over HTTP, never on the socket: sign-in (it sets the cookie) and the upgrade channel. */
const HTTP_ONLY_PREFIXES = ["/api/auth", "/api/hmr"];

/** Whether a call must be made over HTTP instead (see HTTP_ONLY_PREFIXES and sessionKindPath). */
function httpOnly(path: string): boolean {
  const pathname = path.split("?")[0] ?? path;
  return (
    HTTP_ONLY_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    sessionKindPath(pathname)
  );
}

/** The decline marker the platform app answers a path it does not own with, read off one such answer. */
const DECLINE: [string, string] = (() => {
  const probe = declined();
  for (const [name, value] of probe.headers) return [name, value];
  return ["", ""];
})();

const isDeclined = (res: Response): boolean =>
  DECLINE[0] !== "" && res.headers.get(DECLINE[0]) === DECLINE[1];

/** Prefixes a call may address. Upgrade routes — a terminal stream, and this socket's own address — are not calls. */
function callable(path: string): boolean {
  const pathname = path.split("?")[0] ?? path;
  if (pathname === API_SOCKET_PATH) return false;
  if (/^\/api\/terminals\/[^/]+\/stream$/.test(pathname)) return false;
  return pathname.startsWith("/api/") || pathname.startsWith("/server/");
}

/** Whether the call asks for an event stream (the client's one `accept`). */
const wantsStream = ({ call }: CallFrame): boolean =>
  (call.headers?.accept ?? "").includes("text/event-stream");

export interface ApiSocketDeps {
  /**
   * Whether the login the handshake authenticated still exists and has not expired; asking never
   * renews it. Re-asked before every call and on every beat, as the SSE heartbeat re-asks it.
   */
  sessionIsLive: () => boolean;
  /** The platform's routes, entered as the socket's user (Http.fetchAs). */
  fetch: (request: Request) => Promise<Response>;
  /** The same routes, for a call that asks for an event stream: its answer rides the Request in (stream-answer.ts). */
  fetchStream: (request: Request, answer: StreamAnswer) => Promise<Response>;
  /** The origin in-process requests are addressed to: the public origin the client opened the socket on (@prismshadow/penguin-library-http/public-origin), port included. */
  origin: string;
  log: (line: string) => void;
}

function nowHeaders(): Record<string, string> {
  return { date: new Date().toUTCString() };
}

/** Headers of a response worth carrying back: the client reads `date` for server time. */
function responseHeaders(res: Response): Record<string, string> {
  const out = nowHeaders();
  // The headers the Web App's client reads off an answer (api/client.ts): its type, how long a
  // refusal asks it to wait, and the version a Workspace file write produced.
  for (const name of ["content-type", "retry-after", "etag"]) {
    const value = res.headers.get(name);
    if (value !== null) out[name] = value;
  }
  return out;
}

const errorBody = (code: string, message: string) => ({ error: { code, message } });

export function serveApiSocket(ws: WebSocket, deps: ApiSocketDeps): void {
  /** In-flight calls by id; a streaming call stays here until its answer is over. */
  const inflight = new Map<number, AbortController>();
  /** The stream answers among them, for the acks a credit-flow call is paced by. */
  const answers = new Map<number, StreamAnswer>();
  let alive = true;
  let revoked = false;
  /** Ends the socket for good, its calls and streams with it. */
  const end = (code: number, reason: string): false => {
    revoked = true;
    for (const controller of inflight.values()) controller.abort();
    ws.close(code, reason);
    return false;
  };
  // A signed-out login ends the socket, its calls and streams with it: HTTP would refuse its
  // next request, and so does this transport of the same routes.
  const authorized = (): boolean => {
    if (revoked) return false;
    let live: boolean;
    try {
      live = deps.sessionIsLive();
    } catch (err) {
      // No answer about the login at all. It is asked from the frame handler and the beat, where
      // a throw would be uncaught and end the process, so the socket ends instead — as an
      // internal error, not a revocation: the client reconnects, and its handshake asks again.
      deps.log(
        `[socket] the login could not be checked: ${err instanceof Error ? err.message : String(err)}`,
      );
      return end(1011, "the login could not be checked");
    }
    return live || end(1008, "login expired or revoked");
  };

  const send = (frame: ServerFrame): void => {
    // A route or its response body can have waited since admission. Recheck before
    // committing a response; later stream data uses the existing revocation heartbeat.
    if ("status" in frame && !authorized()) return;
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(frame));
  };

  const reject = (id: number, status: number, code: string, message: string): void => {
    send({ id, status, headers: nowHeaders(), body: errorBody(code, message) });
  };
  const httpRequired = (id: number): void =>
    reject(id, 421, "not_on_socket", "This endpoint is served over HTTP only.");

  // Liveness, both ways, on the SSE cadence. A protocol ping: a peer that answers none for
  // two beats is terminated, which releases every subscription it held — the half-dead
  // connection that used to hold an SSE slot forever is exactly what this exists for. And a
  // heartbeat FRAME: a browser cannot see pings, so this is what its own watchdog hears.
  const heartbeat = setInterval(() => {
    if (!authorized()) return;
    if (!alive) {
      ws.terminate();
      return;
    }
    alive = false;
    ws.ping();
    send({ heartbeat: true });
  }, HEARTBEAT_MS);
  heartbeat.unref?.();
  ws.on("pong", () => {
    alive = true;
  });
  // A peer that pings us hears this socket: the hub pings a machine only while it still hears
  // that machine's link. On a slow link our own ping waits behind everything queued ahead of it
  // (a page's worth of history is most of a beat at 10 KB/s), so its pong can come back later
  // than a beat while the peer is receiving all along — dropping it then would cut a live link.
  // A dead link carries no pings, so the check above still ends it; a browser cannot send
  // protocol pings, so nothing changes for one.
  ws.on("ping", () => {
    alive = true;
  });

  ws.on("message", (data, isBinary) => {
    if (!authorized()) return;
    alive = true; // traffic is proof of life too
    if (isBinary) return ws.close(1003, "binary frames are reserved");
    const parsed = parseClientFrame(data.toString());
    if ("error" in parsed) return ws.close(1002, parsed.error);
    const frame = parsed.frame;
    if ("cancel" in frame) {
      inflight.get(frame.id)?.abort(new CallGivenUp());
      return;
    }
    if ("ack" in frame) {
      answers.get(frame.id)?.ack(frame.ack);
      return;
    }
    if (inflight.has(frame.id)) return ws.close(1002, `call id ${frame.id} is in flight`);
    const controller = new AbortController();
    inflight.set(frame.id, controller);
    void start(frame, controller).finally(() => {
      inflight.delete(frame.id);
      answers.delete(frame.id);
    });
  });

  ws.on("close", () => {
    clearInterval(heartbeat);
    for (const controller of inflight.values()) controller.abort();
    inflight.clear();
    answers.clear();
  });
  ws.on("error", (err) => deps.log(`[socket] ${err.message}`));

  /** The starts of the calls that are no streams, one after another. */
  let turns: Promise<void> = Promise.resolve();

  /**
   * Starts a call: a stream at once, any other in a turn of the event loop of its own. The frames
   * of one packet are handed over in one go, so without the turns the synchronous part of every
   * call in it would run before the first of them could go on past its first `await`.
   *
   * A read whose caller is gone by then is dropped. Anything else has arrived and is carried out,
   * as if it had started on arrival: the page that saves a draft as it closes ends its socket
   * right behind the call.
   */
  async function start(frame: CallFrame, controller: AbortController): Promise<void> {
    if (!wantsStream(frame)) {
      turns = turns.then(() => new Promise((resolve) => setImmediate(resolve)));
      await turns;
      if (controller.signal.aborted && frame.call.method === "GET") return;
    }
    await dispatch(frame, controller);
  }

  async function dispatch(frame: CallFrame, controller: AbortController): Promise<void> {
    const { id, call } = frame;
    if (!callable(call.path)) {
      reject(id, 404, "not_found", "Endpoint does not exist.");
      return;
    }
    if (httpOnly(call.path)) {
      httpRequired(id);
      return;
    }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(call.headers ?? {}))
      if (CALL_HEADERS.has(k)) headers[k] = v;
    if (controller.signal.reason instanceof CallGivenUp) headers[GIVEN_UP_HEADER] = "1";
    let body: string | undefined;
    if ("body" in call) {
      body = JSON.stringify(call.body);
      headers["content-type"] ??= "application/json";
    }
    const request = new Request(new URL(call.path, deps.origin), {
      method: call.method,
      headers,
      ...(body !== undefined ? { body } : {}),
      // A caller that went before the start can stop nothing: such a call runs to its end (`start`).
      ...(controller.signal.aborted ? {} : { signal: controller.signal }),
    });
    // The client marks a stream call with the one header of its own it may set (CALL_HEADERS
    // lets it through): that call is handed the answer bound to its id, for its route to
    // answer the stream directly (stream-answer.ts). Every other call is made as any call
    // is, and whatever Response comes back is framed below.
    const answer = wantsStream(frame)
      ? new StreamAnswer(id, send, controller, () => ws.bufferedAmount > HIGH_WATER_BYTES, {
          credit: headers["x-flow"] === CREDIT_FLOW,
        })
      : null;
    if (answer !== null) answers.set(id, answer);
    let res: Response;
    try {
      res = await (answer === null ? deps.fetch(request) : deps.fetchStream(request, answer));
    } catch (err) {
      if (controller.signal.aborted) return;
      deps.log(`[socket] ${call.method} ${call.path}: ${err instanceof Error ? err.message : err}`);
      reject(id, 500, "internal", "Internal server error.");
      return;
    }
    if (answer?.started) {
      // The route answered the stream itself: the Response it returned carries nothing, and
      // the id stays in flight until the answer is over — a cancel frame still reaches it.
      await res.body?.cancel().catch(() => undefined);
      await answer.done;
      return;
    }
    if (controller.signal.aborted) {
      await res.body?.cancel().catch(() => undefined);
      return;
    }
    await answerOnce(id, res, controller.signal);
  }

  /** Frames a Response a route answered without streaming, as any call's answer. */
  async function answerOnce(id: number, res: Response, signal: AbortSignal): Promise<void> {
    if (isDeclined(res)) {
      // Not the platform's to answer: not this transport's to carry either.
      httpRequired(id);
      return;
    }
    // One-shot: JSON parsed, text as text, an empty body as null. A body of another kind
    // (a download) does not ride this transport — the client falls back to HTTP on 415.
    const type = res.headers.get("content-type") ?? "";
    const text = await res.text().catch(() => "");
    // Released while the body was read (a cancel, the socket closing): the caller has given
    // the call up, and an answer now would be a wrong one — a 200 with whatever was read.
    if (signal.aborted) return;
    let parsed: unknown = null;
    if (text !== "") {
      if (type.includes("json")) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      } else if (type.startsWith("text/")) {
        parsed = text;
      } else {
        reject(
          id,
          415,
          "unsupported_transport",
          "This response does not ride the socket; use HTTP.",
        );
        return;
      }
    }
    send({ id, status: res.status, headers: responseHeaders(res), body: parsed });
  }
}
