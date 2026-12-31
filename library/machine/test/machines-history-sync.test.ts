/**
 * A machine Session's history on the hub when the machine's leg misbehaves: the machine is a
 * scripted API socket (the boundary this suite fakes), the reader asks through the
 * `/server/<id>` proxy as the Web App does, and the sync job's timers run on a clock the test
 * moves (machines/history-sync.ts, history-routes.ts).
 *
 * - Given a machine stream that falls silent — no frame, not even its beat — when the
 *   watchdog's time passes, then that call alone is cancelled and asked again, a Session stream
 *   on the same socket keeps its subscription, and the call asked again delivers the window.
 * - Given a large frame still crossing the link, when the watchdog's time passes since the last
 *   whole event but not since the last byte, then the stream is kept.
 * - Given a reader that leaves while its window is on the way, then the machine's call is
 *   cancelled at once.
 * - Given a machine that is not connected, when a window is asked for, then the reader is told
 *   it waits — the attempt, and when the next one is — and the window arrives once it is back.
 * - Given a machine that says beside a window which of the files its replies name exist, then the
 *   reader is told so beside the records.
 * - Given a machine on an older build (its socket answers `history-lines` 421), then the window
 *   is read from its `/messages` over HTTP inside the same stream, the bytes counted as they come;
 *   so is one this server holds no socket to. One that compresses its answer is counted in the
 *   bytes that cross, against the length that crossed, known from the start.
 * - Given a machine that turns this server's session away at the handshake, then the stream ends
 *   with `machine_refused`; given one being brought onto this hub's build, the reader is told it
 *   waits; given one this server no longer lists, the stream ends with `machine_not_found`.
 * - Given a machine stream that keeps ending without moving, then it is asked again only after a
 *   growing wait the reader is told of, never at once in a loop.
 * - Given a machine whose connection is held and whose server nothing reaches, then the reader is
 *   told the server is out of reach (`unreachable`), with the attempt out of five; after five
 *   retries the stream ends with `machine_unreachable`, a read of that machine opened again is
 *   tried once and ends the same way, and once a stream from it has moved, a read waits with every
 *   retry again.
 * - Given the socket to a machine, then the machines list is told when it comes up and when it
 *   closes, and nothing while dials keep failing.
 * - Given a copy that cannot be written, then the window still arrives, from the stream itself.
 * - Given the generation replaced, then every stream it holds ends without an error (the reader
 *   asks the next one), and a stream asked of it afterwards ends at once.
 * - Given a fill another reader's window stream carries, when the last reader staying for the
 *   fill leaves, then that machine call is cancelled.
 * - Given a Session with more subagents held than a `have` can name, then every open loads: its
 *   `have` stays within the machine's ceiling, and a file left out is simply sent again.
 * - Given the copy over its cap, when a stream completes, then an open job's Session is kept
 *   though it was read longest ago, and a Session no job holds goes.
 * - Given copies an earlier run kept, one last read 8 days before and one that day, when the hub
 *   starts over them, then the first goes before anything is read, and the second stays.
 * - Given a Session not read for a week, when a stream completes, then its copy goes, while an
 *   open job's Session read as long ago stays; given one, when the daily sweep comes, then it
 *   goes, while one read again 6 days before stays.
 * - Given a read the copy answers alone (the Trace panel's events), then it counts as a read
 *   across a restart: the copy stays a week from it, and one read only before goes.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import type { Socket } from "node:net";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import type {
  HistoryLinesWindow,
  HistoryProgress,
  TraceEventsResponse,
} from "@prismshadow/penguin-library-trace";
import { machineHistory } from "../src/history-routes.js";
import { MachineSockets, OWN_SILENCE_MAX_PERIODS } from "../src/machine-sockets.js";
import type { MachineSocket } from "../src/machine-sockets.js";
import { LinkActivity } from "../src/link-activity.js";
import { machinesProxy } from "../src/proxy.js";
import type { ProxyTarget } from "../src/proxy.js";
import { TraceCache, dirNameOf } from "../src/trace-cache.js";
import { decodeHistoryHave } from "@prismshadow/penguin-library-trace/history-wire";
import {
  CACHE_SWEEP_MS,
  HistorySync,
  MACHINE_STREAM_STALL_MS,
  MACHINE_STREAM_WATCHDOG_MS,
  SESSION_CONFIRM_TTL_MS,
} from "../src/history-sync.js";
import { eventReader, manualClock, traceLine, windowRecords } from "./fixtures/history-stream.js";
import { makeTempRoot, removeTempRoot } from "./helpers/temp-roots.js";
import { waitFor } from "./helpers/wait-for.js";

const MACHINE = "QS7J4YVgSovi-Z2c";
const SID = "session-2026-10-29-09-00-00-00000001";
const K = `default_agent/${SID}/1`;
const FILE = traceLine(0, "hello", "user") + traceLine(1, "hi there");
const DAY = 24 * 60 * 60 * 1000;

type ClientFrame = { id: number; call?: { path: string }; cancel?: true; ack?: number };

/** The machine's socket and HTTP port: `answer` decides what a call gets; every frame is kept. */
async function scriptedMachine(
  answer: (ws: WebSocket, id: number, path: string) => void,
  httpAnswer: (req: http.IncomingMessage, res: http.ServerResponse) => void = (_req, res) => {
    res.statusCode = 404;
    res.end();
  },
) {
  const server = http.createServer(httpAnswer);
  const wss = new WebSocketServer({ server });
  const frames: ClientFrame[] = [];
  const sockets: WebSocket[] = [];
  let pings = 0;
  wss.on("connection", (ws) => {
    sockets.push(ws);
    ws.on("ping", () => (pings += 1));
    ws.on("message", (data) => {
      const frame = JSON.parse(data.toString()) as ClientFrame;
      frames.push(frame);
      if (frame.call !== undefined) answer(ws, frame.id, frame.call.path);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as { port: number }).port,
    frames,
    /** The ids of the calls made to `pathPart`, in order. */
    calls: (pathPart: string) =>
      frames.filter((f) => f.call?.path.includes(pathPart)).map((f) => f.id),
    cancelled: (id: number) => frames.some((f) => f.id === id && f.cancel === true),
    /** The protocol pings the hub sent. */
    pings: () => pings,
    close: () =>
      new Promise<void>((resolve) => {
        for (const ws of sockets) ws.terminate();
        wss.close(() => server.close(() => resolve()));
      }),
  };
}

/** A TCP valve to `port`: while shut, the bytes coming back are held, and let through as the test says. */
async function valveTo(port: number) {
  let held: Buffer[] = [];
  let shut = false;
  let near: Socket | null = null;
  const open = new Set<Socket>();
  const server = net.createServer((client) => {
    const far = net.connect(port, "127.0.0.1");
    open.add(client);
    open.add(far);
    near = client;
    client.pipe(far);
    far.on("data", (bytes: Buffer) => {
      if (shut) held.push(bytes);
      else client.write(bytes);
    });
    for (const end of [client, far]) {
      end.on("error", () => undefined);
      end.on("close", () => {
        client.destroy();
        far.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as { port: number }).port,
    shut: () => {
      shut = true;
    },
    held: () => held.reduce((n, bytes) => n + bytes.length, 0),
    /** Lets the next `n` held bytes through. */
    release: (n: number) => {
      const all = Buffer.concat(held);
      held = [all.subarray(n)];
      near?.write(all.subarray(0, n));
    },
    open: () => {
      shut = false;
      near?.write(Buffer.concat(held));
      held = [];
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of open) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

const send = (ws: WebSocket, frame: object) => ws.send(JSON.stringify(frame));
/** A stream's start, echoing acknowledged flow as a machine's server does (the hub acks only then). */
const start = (ws: WebSocket, id: number) =>
  send(ws, { id, status: 200, stream: true, headers: { "x-flow": "credit" } });
const event = (
  ws: WebSocket,
  id: number,
  name: string,
  data: unknown,
  eventId: string | null = null,
) => send(ws, { id, event: name, eventId, data: JSON.stringify(data) });

/** The window event of a one-file Session whose whole file is the window. */
const windowOf = (file: string, k = K): HistoryLinesWindow => ({
  envelope: {
    page: {
      earlierTurns: 0,
      units: 1,
      prior: {
        subagentTokens: 0,
        elapsedMs: 0,
        apiMs: 0,
        toolMs: 0,
        sessionTokens: 0,
        contextTokens: 0,
      },
    },
    pendingInputs: [],
    serverNowMs: 1_700_000_000_000,
    status: "idle",
  },
  files: [
    {
      k,
      ino: "11",
      birthtimeMs: 5,
      size: Buffer.byteLength(file),
      records: file.split("\n").length - 1,
      final: false,
    },
  ],
  layout: [
    { k, from: [0, 0], to: [Buffer.byteLength(file), file.split("\n").length - 1], origin: null },
  ],
  stubs: [],
  totals: {
    window: { bytes: Buffer.byteLength(file), lines: file.split("\n").length - 1 },
    heavy: { bytes: 0, lines: 0 },
    fill: { bytes: 0, lines: 0 },
  },
});

/** The Session a machine call names. */
const sessionOf = (callPath: string): string => /\/api\/sessions\/([^/]+)\//.exec(callPath)![1]!;

/** The whole answer of a healthy machine to one window call (the one-file Session it names). */
function answerWindow(ws: WebSocket, id: number, callPath?: string): void {
  const sid = callPath !== undefined ? sessionOf(callPath) : SID;
  const k = `default_agent/${sid}/1`;
  start(ws, id);
  event(ws, id, "window", windowOf(FILE, k));
  event(ws, id, "lines", { k, off: 0, ord: 0, text: FILE });
  event(ws, id, "ready", {});
  event(ws, id, "done", {});
  send(ws, { id, end: true, reason: "closed" });
}

let root: string;
let clock: ReturnType<typeof manualClock>;
let sockets: MachineSockets;
let close: Array<() => Promise<void> | void>;

beforeEach(async () => {
  root = await makeTempRoot();
  clock = manualClock();
  sockets = new MachineSockets(() => undefined);
  close = [];
});

afterEach(async () => {
  for (const fn of close.reverse()) await fn();
  sockets.close();
  await removeTempRoot(root);
});

/** A loopback port nothing listens on: a machine whose server is down behind a held connection. */
async function deadPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

/**
 * The hub's proxy to the machine on `port` (read on every dial when a function: the machine's
 * server moving), its history answered from a copy under the temp root.
 */
function hub(
  port: number | (() => number),
  options: {
    connected?: () => boolean;
    known?: (machineId: string) => boolean;
    /** What the socket cache answers instead of a socket (machine-sockets.ts's refusals). */
    refusal?: () => Response | null;
    cache?: TraceCache;
    /** Sees each socket the job is handed. */
    onSocket?: (socket: MachineSocket) => void;
    /** The machine's link, as MachinesService taps every connection it dials to it. */
    links?: LinkActivity;
    log?: (line: string) => void;
    windowTextMax?: number;
  } = {},
) {
  const connected = options.connected ?? (() => true);
  const links = options.links;
  const agent = (): http.Agent =>
    links === undefined ? new http.Agent() : links.tap(MACHINE, new http.Agent());
  const portOf = typeof port === "number" ? () => port : port;
  const target = (): ProxyTarget | null =>
    connected()
      ? { agent: agent(), port: portOf(), cookie: "c", adoptedAt: null, session: 1 }
      : null;
  const cache = options.cache ?? new TraceCache(path.join(root, "machines", "traces"));
  const refusal = options.refusal;
  const { history, sync } = machineHistory({
    cache,
    sockets: {
      socketFor: async (machineId, at) => {
        const answer = refusal?.() ?? null;
        if (answer !== null) return { answer };
        const got = await sockets.socketFor(machineId, at);
        if ("socket" in got) options.onSocket?.(got.socket);
        return got;
      },
    },
    target: async () => target(),
    ...(options.known !== undefined ? { known: options.known } : {}),
    ...(links !== undefined ? { heardAt: (machineId: string) => links.heardAt(machineId) } : {}),
    log: options.log ?? (() => undefined),
    tuning: {
      clock,
      ...(options.windowTextMax !== undefined ? { windowTextMax: options.windowTextMax } : {}),
    },
  });
  close.push(() => sync.close());
  const proxy = machinesProxy(
    async () => target(),
    undefined,
    () => undefined,
    { sockets, history },
  );
  const get = async (remote: string, headers: Record<string, string> = {}) =>
    (await proxy(new Request(`http://localhost/server/${MACHINE}${remote}`, { headers })))!;
  return { get, sync, cache };
}

/** Reads one Session's window through the hub, to the stream's end. */
async function readWindow(get: (remote: string) => Promise<Response>, sid: string): Promise<void> {
  await eventReader(await get(`/api/sessions/${sid}/history?tailLimit=20`)).finished;
}

/** The key of a one-file Session's file, and where the copy keeps that Session under `copy`. */
const keyOf = (sid: string) => `default_agent/${sid}/1`;
const copyDir = (copy: string, sid: string) => path.join(copy, dirNameOf(MACHINE), dirNameOf(sid));

const progressOf = (events: { event: string; data: string }[]): HistoryProgress[] =>
  events.filter((e) => e.event === "progress").map((e) => JSON.parse(e.data) as HistoryProgress);

describe("a machine Session's history when the machine's leg misbehaves", () => {
  it("cuts only the silent stream at its watchdog and asks again, while a Session stream on the same socket stays", async () => {
    let historyCalls = 0;
    const machine = await scriptedMachine((ws, id, callPath) => {
      if (callPath.includes("/history-lines")) {
        historyCalls += 1;
        if (historyCalls === 1) {
          start(ws, id);
          event(ws, id, "window", windowOf(FILE));
          return; // then silence: no lines, no beat
        }
        answerWindow(ws, id);
        return;
      }
      start(ws, id);
      event(ws, id, "ping", {});
    });
    close.push(machine.close);
    const { get } = hub(machine.port);

    const live = eventReader(
      await get(`/api/sessions/${SID}/stream`, { accept: "text/event-stream" }),
    );
    close.push(live.stop);
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => machine.calls("/history-lines").length === 1 && live.has("ping"));
    const [first] = machine.calls("/history-lines");
    const [session] = machine.calls("/stream");

    clock.advance(MACHINE_STREAM_WATCHDOG_MS);
    // The cut stream brought nothing but its window: asked again after the first wait.
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 1));
    clock.advance(1_000);
    await waitFor(() => history.has("done"));

    expect(machine.cancelled(first!)).toBe(true);
    expect(machine.calls("/history-lines")).toHaveLength(2);
    expect(machine.cancelled(session!)).toBe(false);
    expect(windowRecords(history.events)).toEqual(
      FILE.trim()
        .split("\n")
        .map((l, ordinal) => ({
          ...(JSON.parse(l) as object),
          tracePosition: { fileIndex: 1, ordinal },
        })),
    );
  });

  it("keeps a stream whose large frame is still crossing the link, its bytes heard though no event is whole", async () => {
    let valve: Awaited<ReturnType<typeof valveTo>> | null = null;
    // A window frame far larger than what a slow link carries in one watchdog (as an older
    // machine sends it, whole; the extra field is nothing the hub reads).
    const padded = { ...windowOf(FILE), pad: "p".repeat(300_000) };
    const machine = await scriptedMachine((ws, id) => {
      valve!.shut();
      start(ws, id);
      event(ws, id, "window", padded);
      event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE });
      event(ws, id, "ready", {});
      event(ws, id, "done", {});
      send(ws, { id, end: true, reason: "closed" });
    });
    close.push(machine.close);
    valve = await valveTo(machine.port);
    close.push(valve.close);
    let heard = 0;
    const { get } = hub(valve.port, {
      onSocket: (socket) => void socket.onTraffic(() => (heard += 1)),
    });

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => valve!.held() > 300_000);
    valve.release(1_000);
    await waitFor(() => heard > 0);
    clock.advance(10_000);
    const before = heard;
    valve.release(100_000);
    await waitFor(() => heard > before);
    // Past the watchdog since the last whole event, but not since the last byte.
    clock.advance(6_000);
    valve.open();
    await waitFor(() => history.has("done"));
    expect(machine.calls("/history-lines")).toHaveLength(1);
  });

  /**
   * A machine whose history stream sends its window and then nothing until `release`, and whose
   * HTTP side answers one long request a piece at a time, as the test says: a proxied answer
   * taking the machine's whole link while the stream behind it on the socket hears nothing.
   */
  async function busyLink() {
    let released: (() => void) | null = null;
    let historyCalls = 0;
    let answer: http.ServerResponse | null = null;
    const machine = await scriptedMachine(
      (ws, id, callPath) => {
        if (!callPath.includes("/history-lines")) return;
        historyCalls += 1;
        if (historyCalls > 1) {
          answerWindow(ws, id);
          return;
        }
        start(ws, id);
        event(ws, id, "window", windowOf(FILE));
        released = () => {
          event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE });
          event(ws, id, "ready", {});
          event(ws, id, "done", {});
          send(ws, { id, end: true, reason: "closed" });
        };
      },
      (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.write("[");
        answer = res;
      },
    );
    close.push(machine.close);
    const links = new LinkActivity(clock);
    const logged: string[] = [];
    const { get } = hub(machine.port, { links, log: (line) => logged.push(line) });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => released !== null && links.heardAt(MACHINE) !== null);
    const models = await get("/api/projects/default_project/models");
    await waitFor(() => answer !== null);
    // The long answer, read as the page reads it: a piece has crossed once it is read.
    const body = models.body!.getReader();
    let read = 0;
    let sent = 1;
    const readTo = async (bytes: number) => {
      while (read < bytes) read += (await body.read()).value?.length ?? Number.POSITIVE_INFINITY;
    };
    close.push(async () => {
      answer?.end("]");
      await body.cancel();
    });
    await readTo(sent);
    return {
      machine,
      history,
      models,
      /** One more piece of the long answer crosses the link at the clock's now. */
      piece: async () => {
        const piece = `"${"m".repeat(1_000)}",`;
        answer!.write(piece);
        sent += piece.length;
        await readTo(sent);
        expect(links.heardAt(MACHINE)).toBe(clock.now().getTime());
      },
      release: () => released!(),
      waited: () => progressOf(history.events).some((p) => p.waiting !== null),
      /** The streams the watchdog has cut (it says so as it cuts, before anything else moves). */
      cuts: () =>
        logged.filter((line) => line.includes(`nothing in ${MACHINE_STREAM_WATCHDOG_MS} ms`))
          .length,
    };
  }

  it("keeps a stream that hears nothing while another connection's answer still crosses the machine's link", async () => {
    const link = await busyLink();

    // Twenty seconds without a byte on the stream's own socket, past its watchdog, while the
    // link carries the other answer the whole time.
    for (let i = 0; i < 4; i += 1) {
      await link.piece();
      clock.advance(5_000);
    }
    expect(link.cuts()).toBe(0);
    link.release();
    await waitFor(() => link.history.has("done"));

    expect(link.waited()).toBe(false);
    expect(link.machine.calls("/history-lines")).toHaveLength(1);
    expect(windowRecords(link.history.events)).toHaveLength(2);
    expect(link.models.status).toBe(200);
  });

  it("asks again once nothing at all came from the machine for the watchdog, counted from the link's last byte", async () => {
    const link = await busyLink();
    await link.piece();
    clock.advance(5_000);
    await link.piece();

    // The link went quiet five seconds after the stream's last event: still alive at 15 s from
    // that event, cut at 15 s from the link's last byte, and asked again after the first wait.
    clock.advance(MACHINE_STREAM_WATCHDOG_MS - 1);
    expect(link.cuts()).toBe(0);
    clock.advance(1);
    expect(link.cuts()).toBe(1);
    const [first] = link.machine.calls("/history-lines");
    await waitFor(() => link.waited());
    expect(progressOf(link.history.events).at(-1)?.waiting).toMatchObject({ attempt: 1 });
    clock.advance(1_000);
    await waitFor(() => link.history.has("done"));
    expect(link.machine.cancelled(first!)).toBe(true);
    expect(link.machine.calls("/history-lines")).toHaveLength(2);
  });

  it("keeps nothing of bytes past the end the machine gave their file, and asks again after a wait", async () => {
    let calls = 0;
    const machine = await scriptedMachine((ws, id) => {
      calls += 1;
      if (calls > 1) {
        answerWindow(ws, id);
        return;
      }
      start(ws, id);
      event(ws, id, "window", windowOf(FILE));
      event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE + traceLine(2, "past the end") });
    });
    close.push(machine.close);
    const { get, cache } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 1));
    expect(cache.usedBytes).toBe(0);
    clock.advance(1_000);
    await waitFor(() => history.has("done"));
    expect(cache.usedBytes).toBe(Buffer.byteLength(FILE));
    expect(windowRecords(history.events)).toHaveLength(2);
  });

  it("asks again after a wait when a window's parts outgrow any window", async () => {
    let calls = 0;
    const machine = await scriptedMachine((ws, id) => {
      calls += 1;
      if (calls > 1) {
        answerWindow(ws, id);
        return;
      }
      start(ws, id);
      for (let i = 0; i < 3; i += 1)
        event(ws, id, "window-part", { text: "w".repeat(600), last: false });
    });
    close.push(machine.close);
    const { get } = hub(machine.port, { windowTextMax: 1_000 });

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 1));
    clock.advance(1_000);
    await waitFor(() => history.has("done"));
    expect(machine.calls("/history-lines")).toHaveLength(2);
  });

  it("hears a socket's bytes for any number of streams with one listener on its connection", async () => {
    const machine = await scriptedMachine((ws, id) => {
      start(ws, id);
      event(ws, id, "ping", {});
    });
    close.push(machine.close);
    const got = await sockets.socketFor(MACHINE, {
      agent: new http.Agent(),
      port: machine.port,
      cookie: "c",
      session: 1,
    });
    if (!("socket" in got)) throw new Error("no socket");
    const warnings: Error[] = [];
    const warned = (warning: Error) => warnings.push(warning);
    process.on("warning", warned);
    close.push(() => void process.off("warning", warned));
    let heard = 0;
    for (let i = 0; i < 20; i += 1) got.socket.onTraffic(() => (heard += 1));

    got.socket.call(
      { method: "GET", path: "/api/events", headers: { accept: "text/event-stream" } },
      {
        onStart: () => undefined,
        onEvent: () => undefined,
        onEnd: () => undefined,
        onResponse: () => undefined,
      },
    );
    await waitFor(() => heard >= 20);
    await new Promise((resolve) => setImmediate(resolve));
    expect(warnings.filter((w) => w.name === "MaxListenersExceededWarning")).toEqual([]);
  });

  /** A socket to `port` from sockets of their own, dropped after `SILENCE` ms of nothing. */
  const SILENCE = 400;
  async function slowSocket(port: number, links?: LinkActivity) {
    const own = new MachineSockets(() => undefined, {
      silenceMs: SILENCE,
      ...(links !== undefined
        ? { heardAt: (id: string) => links.heardAt(id), rateOf: (id: string) => links.rate(id) }
        : {}),
    });
    close.push(() => own.close());
    const got = await own.socketFor(MACHINE, {
      agent: new http.Agent(),
      port,
      cookie: "c",
      session: 1,
    });
    if (!("socket" in got)) throw new Error("no socket");
    let closedAt: number | null = null;
    got.socket.onClose(() => (closedAt ??= Date.now()));
    return { socket: got.socket, closedAt: () => closedAt };
  }
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Lets an ask the hub started behind an answer reach the machine, if it was going to. */
  const settle = () => pause(100);

  it("keeps a machine's socket up while one message trickles in past its silence, telling the machine it hears it, and drops it after true silence", async () => {
    let valve: Awaited<ReturnType<typeof valveTo>> | null = null;
    const machine = await scriptedMachine((ws, id) => {
      valve!.shut();
      start(ws, id);
      event(ws, id, "window", { pad: randomBytes(45_000).toString("base64") });
    });
    close.push(machine.close);
    valve = await valveTo(machine.port);
    close.push(valve.close);
    const { socket, closedAt } = await slowSocket(valve.port);
    const events: string[] = [];
    socket.call(
      { method: "GET", path: "/api/slow", headers: { accept: "text/event-stream" } },
      {
        onStart: () => undefined,
        onEvent: (frame) => void events.push(frame.event),
        onEnd: () => undefined,
        onResponse: () => undefined,
      },
    );
    await waitFor(() => valve!.held() > 60_000);

    // About 60 KB at 1 KB per 30 ms: some four silence periods with no whole message.
    const began = Date.now();
    while (valve.held() > 0) {
      valve.release(1_000);
      await pause(30);
    }
    const lastByte = Date.now();
    await waitFor(() => events.length === 1);
    expect(lastByte - began).toBeGreaterThan(3 * SILENCE);
    expect(closedAt()).toBeNull();
    expect(machine.pings()).toBeGreaterThan(0);

    await waitFor(() => closedAt() !== null, 4 * SILENCE);
    expect(closedAt()! - lastByte).toBeGreaterThanOrEqual(SILENCE - 50);
  }, 15_000);

  /** Bytes at `perTick` every 50 ms on another connection to the machine, until stopped. */
  function busyLinkOf(links: LinkActivity, perTick: number) {
    let busy = true;
    let last = Date.now();
    void (async () => {
      while (busy) {
        links.heard(MACHINE, perTick);
        last = Date.now();
        await pause(50);
      }
    })();
    const stop = () => {
      busy = false;
      return last;
    };
    close.push(() => void stop());
    return stop;
  }

  it("drops a machine's socket whose own channel has been silent twice the period on a link fast enough that nothing could hold it back", async () => {
    const machine = await scriptedMachine(() => undefined);
    close.push(machine.close);
    const valve = await valveTo(machine.port);
    close.push(valve.close);
    const links = new LinkActivity();
    const { closedAt } = await slowSocket(valve.port, links);
    // Nothing more comes back on the socket's own connection, not even an answer to a ping,
    // while the rest of the link carries some 20 MB/s.
    valve.shut();
    const shut = Date.now();
    const stop = busyLinkOf(links, 1_000_000);

    await pause(1.5 * SILENCE);
    expect(closedAt()).toBeNull();
    await waitFor(() => closedAt() !== null, 4 * SILENCE);
    expect(closedAt()! - shut).toBeGreaterThanOrEqual(2 * SILENCE - 50);
    stop();
  }, 15_000);

  it("drops a machine's socket whose own channel stays silent behind a link that only trickles, once it has waited the most it ever waits", async () => {
    const machine = await scriptedMachine(() => undefined);
    close.push(machine.close);
    const valve = await valveTo(machine.port);
    close.push(valve.close);
    const links = new LinkActivity();
    const { closedAt } = await slowSocket(valve.port, links);
    // About 100 B/s on another channel: 2 MiB of queue at that rate would excuse hours.
    valve.shut();
    const shut = Date.now();
    const stop = busyLinkOf(links, 5);

    await waitFor(() => closedAt() !== null, (OWN_SILENCE_MAX_PERIODS + 4) * SILENCE);
    stop();
    expect(closedAt()! - shut).toBeGreaterThanOrEqual(OWN_SILENCE_MAX_PERIODS * SILENCE - 50);
  }, 20_000);

  it("keeps a machine's socket whose own channel is starved behind a slow busy link, and drops it once the whole link is idle", async () => {
    const machine = await scriptedMachine(() => undefined);
    close.push(machine.close);
    const valve = await valveTo(machine.port);
    close.push(valve.close);
    const links = new LinkActivity();
    const { closedAt } = await slowSocket(valve.port, links);
    // Some 10 KB/s on another channel: what it can queue ahead of this socket takes minutes.
    valve.shut();
    const stop = busyLinkOf(links, 500);

    await pause(5 * SILENCE);
    expect(closedAt()).toBeNull();
    const lastByte = stop();
    await waitFor(() => closedAt() !== null, 4 * SILENCE);
    expect(closedAt()! - lastByte).toBeGreaterThanOrEqual(SILENCE - 50);
  }, 15_000);

  it("tells the reader the machine is slow when its stream carries only beats for a minute, and goes on", async () => {
    let carry: ((name: string, data: unknown) => void) | null = null;
    const machine = await scriptedMachine((ws, id) => {
      start(ws, id);
      event(ws, id, "window", windowOf(FILE));
      carry = (name, data) => event(ws, id, name, data);
    });
    close.push(machine.close);
    let bytes = 0;
    const { get } = hub(machine.port, {
      onSocket: (socket) => void socket.onTraffic(() => (bytes += 1)),
    });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    // The window handled here (its phase begun) before the clock moves: the minute counts from it.
    await waitFor(() => carry !== null && progressOf(history.events).length > 0);
    const beat = async () => {
      const before = bytes;
      carry!("ping", {});
      await waitFor(() => bytes > before);
    };
    const slow = () => progressOf(history.events).some((p) => p.waiting?.reason === "slow");

    // A route stuck over there: beats every five seconds, nothing else.
    for (let at = 0; at < MACHINE_STREAM_STALL_MS - 5_000; at += 5_000) {
      clock.advance(5_000);
      await beat();
    }
    expect(slow()).toBe(false);
    clock.advance(5_000);
    await beat();
    await waitFor(() => slow());

    carry!("lines", { k: K, off: 0, ord: 0, text: FILE });
    carry!("ready", {});
    carry!("done", {});
    await waitFor(() => history.has("done"));
    expect(progressOf(history.events).at(-1)?.waiting ?? null).toBeNull();
    expect(machine.calls("/history-lines")).toHaveLength(1);
  });

  it("does not call the machine slow while this server is the one behind on writing what it sent", async () => {
    let carry: ((name: string, data: unknown) => void) | null = null;
    const machine = await scriptedMachine((ws, id) => {
      start(ws, id);
      event(ws, id, "window", windowOf(FILE));
      event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE });
      carry = (name, data) => event(ws, id, name, data);
    });
    close.push(machine.close);
    // A disk that takes its time: the lines wait on it, and so does their ack.
    let release: () => void = () => undefined;
    const written = new Promise<void>((resolve) => (release = resolve));
    class SlowDisk extends TraceCache {
      override async commit(...args: Parameters<TraceCache["commit"]>) {
        await written;
        return super.commit(...args);
      }
    }
    let bytes = 0;
    const { get } = hub(machine.port, {
      cache: new SlowDisk(path.join(root, "machines", "traces")),
      onSocket: (socket) => void socket.onTraffic(() => (bytes += 1)),
    });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => carry !== null && progressOf(history.events).length > 0);
    // The machine beats while it waits for the ack, for longer than a minute.
    for (let at = 0; at <= MACHINE_STREAM_STALL_MS + 5_000; at += 5_000) {
      clock.advance(5_000);
      const before = bytes;
      carry!("ping", {});
      await waitFor(() => bytes > before);
    }
    // Long enough for a notice said meanwhile to reach the reader (progress goes out every 250 ms).
    await pause(400);
    release();
    carry!("ready", {});
    carry!("done", {});
    await waitFor(() => history.has("done"));
    expect(progressOf(history.events).some((p) => p.waiting?.reason === "slow")).toBe(false);
  });

  /**
   * A machine whose HTTP side answers `GET /api/sessions/<SID>` as `said` says (there, gone,
   * refused, or never), counting the asks; the copy holds its one-file Session after one read.
   */
  async function askedMachine() {
    const state = {
      said: "there" as "there" | "gone" | "refused" | "broken" | "never",
      asked: 0,
    };
    const hanging: http.ServerResponse[] = [];
    const machine = await scriptedMachine(answerWindow, (req, res) => {
      if (req.url !== `/api/sessions/${SID}`) {
        res.statusCode = 404;
        res.end();
        return;
      }
      state.asked += 1;
      res.setHeader("content-type", "application/json");
      if (state.said === "never") {
        hanging.push(res);
      } else if (state.said === "there") {
        res.end(JSON.stringify({ session: { sessionId: SID, projectId: "default_project" } }));
      } else if (state.said === "broken") {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: { code: "internal", message: "Oops." } }));
      } else if (state.said === "gone") {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: { code: "session_not_found", message: "No." } }));
      } else {
        res.statusCode = 403;
        res.end(JSON.stringify({ error: { code: "session_forbidden", message: "Not you." } }));
      }
    });
    // Torn down in reverse: the unanswered asks are cut before the machine's server closes.
    close.push(machine.close);
    close.push(() => {
      for (const res of hanging) res.socket?.destroy();
    });
    const link = { connected: true };
    const { get, cache, sync } = hub(machine.port, { connected: () => link.connected });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await history.finished;
    const events = `/api/sessions/${SID}/traces/1?offset=0&limit=2`;
    return { state, link, get, cache, sync, events };
  }

  it("answers from the copy at once and asks the machine behind it whether the Session is still there, once a while, dropping the copy once it is gone", async () => {
    const m = await askedMachine();

    expect((await m.get(m.events)).status).toBe(200);
    await waitFor(() => m.state.asked === 1);
    expect((await m.get(m.events)).status).toBe(200);
    await settle();
    expect(m.state.asked).toBe(1);
    clock.advance(SESSION_CONFIRM_TTL_MS);
    expect((await m.get(m.events)).status).toBe(200);
    await waitFor(() => m.state.asked === 2);

    // Away: the copy's last word stands, and nothing is asked.
    m.link.connected = false;
    clock.advance(SESSION_CONFIRM_TTL_MS);
    expect((await m.get(m.events)).status).toBe(200);
    await settle();
    expect(m.state.asked).toBe(2);
    expect(m.cache.usedBytes).toBeGreaterThan(0);

    // Deleted over there, with nothing heard of it here: answered once more from the copy while
    // the machine is asked, and no more once it said so.
    m.link.connected = true;
    m.state.said = "gone";
    clock.advance(SESSION_CONFIRM_TTL_MS);
    expect((await m.get(m.events)).status).toBe(200);
    await waitFor(() => m.cache.usedBytes === 0);
    expect((await m.get(m.events)).status).toBe(404);
  });

  it("answers from the copy at once while the machine is connected but silent, asking it once a while", async () => {
    const m = await askedMachine();
    m.state.said = "never";

    for (let i = 0; i < 3; i += 1) {
      const began = Date.now();
      expect((await m.get(m.events)).status).toBe(200);
      expect(Date.now() - began).toBeLessThan(1_000);
    }
    await waitFor(() => m.state.asked === 1);
    expect(m.state.asked).toBe(1);
  });

  it("keeps the copy of a Session the machine will not show this server, and goes on answering from it", async () => {
    const m = await askedMachine();
    m.state.said = "refused";
    const held = m.cache.usedBytes;

    expect((await m.get(m.events)).status).toBe(200);
    await waitFor(() => m.state.asked === 1);
    await waitFor(() => m.sync.known(MACHINE, SID)?.kind === "refused");
    expect((await m.get(m.events)).status).toBe(200);
    await settle();
    expect(m.cache.usedBytes).toBe(held);
    expect(m.state.asked).toBe(1);
  });

  it("asks a machine that gave no usable answer only once a while, answering from the copy meanwhile", async () => {
    const m = await askedMachine();
    m.state.said = "broken";

    expect((await m.get(m.events)).status).toBe(200);
    await waitFor(() => m.sync.known(MACHINE, SID)?.kind === "unknown");
    expect((await m.get(m.events)).status).toBe(200);
    await settle();
    expect(m.state.asked).toBe(1);
  });

  it("keeps the machines' word on only so many Sessions, the least recently told forgotten first", async () => {
    const sync = new HistorySync({
      cache: new TraceCache(path.join(root, "machines", "traces")),
      target: async () => ({
        agent: new http.Agent(),
        port: 1,
        cookie: "c",
        adoptedAt: null,
        session: 1,
      }),
      socket: () => Promise.reject(new Error("no socket in this case")),
      http: async () => Response.json({ session: { projectId: "default_project" } }),
      log: () => undefined,
      clock,
      factsKept: 2,
    });
    close.push(() => sync.close());
    for (const sid of ["a", "b", "c"]) await sync.sessionOn(MACHINE, sid);

    expect(sync.known(MACHINE, "a")).toBeNull();
    expect(sync.known(MACHINE, "b")?.kind).toBe("there");
    expect(sync.known(MACHINE, "c")?.kind).toBe("there");
  });

  it("cancels the machine's call the moment its last reader leaves, even in the middle of the fill", async () => {
    const machine = await scriptedMachine((ws, id) => {
      // The window, then a fill that never ends.
      start(ws, id);
      event(ws, id, "window", {
        ...windowOf(FILE),
        totals: { ...windowOf(FILE).totals, fill: { bytes: 1_000_000, lines: 100 } },
      });
      event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE });
      event(ws, id, "ready", {});
    });
    close.push(machine.close);
    const { get } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20&fill=1`));
    await waitFor(() => history.has("done"));
    const [call] = machine.calls("/history-lines");
    expect(new URL(machine.frames[0]!.call!.path, "http://x").searchParams.get("fill")).toBe("1");
    expect(machine.cancelled(call!)).toBe(false);

    await history.stop();
    await waitFor(() => machine.cancelled(call!));
  });

  it("runs one machine call at a time, and a reader leaving mid-window lets the next one's go", async () => {
    let historyCalls = 0;
    const machine = await scriptedMachine((ws, id) => {
      historyCalls += 1;
      if (historyCalls === 1) {
        start(ws, id);
        event(ws, id, "window", windowOf(FILE));
        return;
      }
      answerWindow(ws, id);
    });
    close.push(machine.close);
    const { get } = hub(machine.port);

    const leaving = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await waitFor(() => machine.calls("/history-lines").length === 1);
    const staying = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=5`));
    close.push(staying.stop);
    const [first] = machine.calls("/history-lines");
    expect(machine.calls("/history-lines")).toHaveLength(1);

    await leaving.stop();
    await waitFor(() => staying.has("done"));
    expect(machine.cancelled(first!)).toBe(true);
    const calls = machine.frames.filter((f) => f.call?.path.includes("/history-lines"));
    expect(
      calls.map((f) => new URL(f.call!.path, "http://x").searchParams.get("tailLimit")),
    ).toEqual(["20", "5"]);
  });

  it("tells the reader it waits for a machine that is away, and delivers once it is back", async () => {
    let connected = false;
    const machine = await scriptedMachine(answerWindow);
    close.push(machine.close);
    const { get } = hub(machine.port, { connected: () => connected });

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 1));
    expect(progressOf(history.events).at(-1)?.waiting).toEqual({
      reason: "not_connected",
      attempt: 1,
      maxAttempts: 5,
      nextAt: clock.now().getTime() + 1_000,
    });

    clock.advance(1_000);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 2));
    expect(progressOf(history.events).at(-1)?.waiting?.nextAt).toBe(clock.now().getTime() + 2_000);
    expect(machine.calls("/history-lines")).toEqual([]);

    connected = true;
    clock.advance(2_000);
    await waitFor(() => history.has("done"));
    expect(
      history
        .named()
        .map((e) => e.event)
        .slice(-3),
    ).toEqual(["page", "records", "done"]);
  });

  it("passes on what the machine says of the files its replies name", async () => {
    const namedFiles = { existing: ["out/a.md"], missing: ["b.md"] };
    const machine = await scriptedMachine((ws, id) => {
      const window = windowOf(FILE);
      start(ws, id);
      event(ws, id, "window", { ...window, envelope: { ...window.envelope, namedFiles } });
      event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE });
      event(ws, id, "ready", {});
      event(ws, id, "done", {});
      send(ws, { id, end: true, reason: "closed" });
    });
    close.push(machine.close);
    const { get } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => history.has("done"));
    const page = JSON.parse(history.events.find((e) => e.event === "page")!.data) as object;
    expect(page).toMatchObject({ namedFiles });
  });

  it("reads an older machine's window from its /messages over HTTP, counting the bytes", async () => {
    const messages = FILE.trim()
      .split("\n")
      .map((l, ordinal) => ({
        ...(JSON.parse(l) as object),
        tracePosition: { fileIndex: 1, ordinal },
      }));
    const body = JSON.stringify({
      messages,
      page: {
        earlierTurns: 0,
        prior: {
          subagentTokens: 0,
          elapsedMs: 0,
          apiMs: 0,
          toolMs: 0,
          sessionTokens: 0,
          contextTokens: 0,
        },
      },
    });
    const asked: string[] = [];
    const machine = await scriptedMachine(
      (ws, id) =>
        send(ws, {
          id,
          status: 421,
          headers: {},
          body: {
            error: { code: "not_on_socket", message: "This endpoint is served over HTTP only." },
          },
        }),
      (req, res) => {
        asked.push(req.url ?? "");
        res.setHeader("content-type", "application/json");
        res.setHeader("content-length", Buffer.byteLength(body));
        res.end(body);
      },
    );
    close.push(machine.close);
    const { get } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => history.has("done"));

    expect(asked).toEqual([`/api/sessions/${SID}/messages?tailLimit=20`]);
    expect(progressOf(history.events).at(-1)).toMatchObject({
      phase: "window",
      doneBytes: Buffer.byteLength(body),
      totalBytes: Buffer.byteLength(body),
    });
    expect(windowRecords(history.events)).toEqual(messages);
  });

  it("counts an older machine's compressed window in the bytes that cross, its total known at once", async () => {
    const messages = Array.from({ length: 40 }, (_, ordinal) => ({
      ...(JSON.parse(traceLine(ordinal, `line ${ordinal} `.repeat(40))) as object),
      tracePosition: { fileIndex: 1, ordinal },
    }));
    const prior = {
      subagentTokens: 0,
      elapsedMs: 0,
      apiMs: 0,
      toolMs: 0,
      sessionTokens: 0,
      contextTokens: 0,
    };
    const body = JSON.stringify({ messages, page: { earlierTurns: 0, prior } });
    // A build that compresses its JSON answers and has no history-lines: brotli when asked for.
    const packed = zlib.brotliCompressSync(body);
    const asked: (string | undefined)[] = [];
    const machine = await scriptedMachine(
      (ws, id) =>
        send(ws, {
          id,
          status: 421,
          headers: {},
          body: { error: { code: "not_on_socket", message: "HTTP only." } },
        }),
      (req, res) => {
        asked.push(req.headers["accept-encoding"]);
        res.setHeader("content-type", "application/json");
        res.setHeader("content-encoding", "br");
        res.setHeader("content-length", packed.byteLength);
        res.end(packed);
      },
    );
    close.push(machine.close);
    const { get } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => history.has("done"));

    // Every reading of the window's amount names the same whole: what crossed, not what it held.
    const readings = progressOf(history.events).filter(
      (p) => p.phase === "window" && p.totalBytes > 0,
    );
    expect(asked).toEqual(["br, gzip"]);
    expect(packed.byteLength).toBeLessThan(Buffer.byteLength(body) / 4);
    expect(readings.map((p) => p.totalBytes)).toEqual(readings.map(() => packed.byteLength));
    expect(readings.at(-1)?.doneBytes).toBe(packed.byteLength);
    expect(windowRecords(history.events)).toEqual(messages);
  });

  it("says how many Tasks an older machine's window holds, its own page saying none", async () => {
    // Three Tasks, then an input the machine holds that its Trace has not caught up to.
    const lines = [0, 1, 2].flatMap((i) => [
      traceLine(2 * i, `question ${i}`, "user"),
      traceLine(2 * i + 1, `answer ${i}`),
    ]);
    const held = JSON.parse(traceLine(6, "and one more", "user")) as object;
    const body = JSON.stringify({
      messages: [
        ...lines.map((l, ordinal) => ({
          ...(JSON.parse(l) as object),
          tracePosition: { fileIndex: 1, ordinal },
        })),
        held,
      ],
      page: {
        earlierTurns: 4,
        prior: {
          subagentTokens: 0,
          elapsedMs: 0,
          apiMs: 0,
          toolMs: 0,
          sessionTokens: 0,
          contextTokens: 0,
        },
      },
    });
    const machine = await scriptedMachine(
      (ws, id) =>
        send(ws, {
          id,
          status: 421,
          headers: {},
          body: { error: { code: "not_on_socket", message: "HTTP only." } },
        }),
      (_req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(body);
      },
    );
    close.push(machine.close);
    const { get } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=3`));
    close.push(history.stop);
    await waitFor(() => history.has("done"));

    const page = JSON.parse(history.events.find((e) => e.event === "page")!.data) as {
      page: { units: number; earlierTurns: number };
    };
    expect(page.page).toMatchObject({ units: 3, earlierTurns: 4 });
  });

  it("counts inputs held behind a running Task's prompt with that Task on an older page that marks no record", async () => {
    // A build older than trace positions: three Tasks, the third running, two inputs held behind it.
    const records = [0, 1, 2]
      .flatMap((i) => [
        traceLine(2 * i, `question ${i}`, "user"),
        traceLine(2 * i + 1, `answer ${i}`),
      ])
      .slice(0, 5)
      .concat([traceLine(6, "held one", "user"), traceLine(7, "held two", "user")])
      .map((line) => JSON.parse(line) as object);
    const body = JSON.stringify({
      messages: records,
      live: { cursor: "7", fragments: [] },
      page: {
        earlierTurns: 0,
        prior: {
          subagentTokens: 0,
          elapsedMs: 0,
          apiMs: 0,
          toolMs: 0,
          sessionTokens: 0,
          contextTokens: 0,
        },
      },
    });
    const machine = await scriptedMachine(
      (ws, id) =>
        send(ws, {
          id,
          status: 421,
          headers: {},
          body: { error: { code: "not_on_socket", message: "HTTP only." } },
        }),
      (_req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(body);
      },
    );
    close.push(machine.close);
    const { get } = hub(machine.port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=3`));
    close.push(history.stop);
    await waitFor(() => history.has("done"));
    const page = JSON.parse(history.events.find((e) => e.event === "page")!.data) as {
      page: { units: number };
    };
    expect(page.page.units).toBe(3);
  });

  it.each([
    ["has no socket to offer this server", "machine_socket_unavailable", 502],
    ["is on a build this hub cannot bring it to", "machine_incompatible", 502],
  ])("reads the window over HTTP from a machine that %s", async (_name, code, status) => {
    const body = JSON.stringify({
      messages: [],
      page: {
        earlierTurns: 0,
        prior: {
          subagentTokens: 0,
          elapsedMs: 0,
          apiMs: 0,
          toolMs: 0,
          sessionTokens: 0,
          contextTokens: 0,
        },
      },
    });
    const machine = await scriptedMachine(answerWindow, (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(body);
    });
    close.push(machine.close);
    const { get } = hub(machine.port, {
      refusal: () => Response.json({ error: { code, message: "no socket" } }, { status }),
    });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => history.has("done"));
    expect(machine.calls("/history-lines")).toEqual([]);
  });

  it("ends the stream with session_forbidden when the machine will not show the Session, keeping its copy and never waiting", async () => {
    let calls = 0;
    const machine = await scriptedMachine((ws, id) => {
      calls += 1;
      if (calls === 1) {
        answerWindow(ws, id);
        return;
      }
      send(ws, {
        id,
        status: 403,
        headers: {},
        body: {
          error: { code: "session_forbidden", message: "This account may not read this Session." },
        },
      });
    });
    close.push(machine.close);
    const { get, cache } = hub(machine.port);
    const first = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await first.finished;
    const held = cache.usedBytes;
    expect(held).toBeGreaterThan(0);

    const refused = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await refused.finished;
    const error = refused.events.find((e) => e.event === "error");
    expect(JSON.parse(error!.data)).toMatchObject({ code: "session_forbidden" });
    expect(progressOf(refused.events).some((p) => p.waiting !== null)).toBe(false);
    expect(machine.calls("/history-lines")).toHaveLength(2);
    expect(cache.usedBytes).toBe(held);
  });

  it("ends the stream with machine_refused when the machine turns this server's session away", async () => {
    const { get } = hub(1, {
      refusal: () =>
        Response.json(
          {
            error: {
              code: "machine_socket_refused",
              message: "m answered the API socket handshake with 401; update the program on it",
            },
          },
          { status: 502 },
        ),
    });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await history.finished;
    const last = history.named().at(-1)!;
    expect(last.event).toBe("error");
    expect((JSON.parse(last.data) as { code: string }).code).toBe("machine_refused");
  });

  it("tells the reader it waits while the machine is brought onto this hub's build", async () => {
    let upgrading = true;
    const machine = await scriptedMachine(answerWindow);
    close.push(machine.close);
    const { get } = hub(machine.port, {
      refusal: () =>
        upgrading
          ? Response.json(
              { error: { code: "machine_upgrading", message: "installing" } },
              { status: 503 },
            )
          : null,
    });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.reason === "retrying"));
    upgrading = false;
    clock.advance(1_000);
    await waitFor(() => history.has("done"));
  });

  it("ends the stream with machine_not_found for a machine this server no longer lists", async () => {
    const { get } = hub(1, { connected: () => false, known: () => false });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await history.finished;
    const last = history.named().at(-1)!;
    expect(last.event).toBe("error");
    expect((JSON.parse(last.data) as { code: string }).code).toBe("machine_not_found");
  });

  it("asks a machine stream that keeps ending without moving again only after a wait it tells of", async () => {
    let calls = 0;
    const machine = await scriptedMachine((ws, id) => {
      calls += 1;
      start(ws, id);
      event(ws, id, "window", windowOf(FILE));
      send(ws, { id, end: true, reason: "closed" });
    });
    close.push(machine.close);
    const { get } = hub(machine.port);
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 1));
    expect(calls).toBe(1);
    expect(progressOf(history.events).at(-1)?.waiting).toMatchObject({
      reason: "retrying",
      attempt: 1,
    });

    clock.advance(1_000);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 2));
    expect(calls).toBe(2);
  });

  it("says the machine's server is out of reach, not that the machine is silent, when the connection is held and nothing gets through", async () => {
    const { get } = hub(await deadPort());
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === 1));
    expect(progressOf(history.events).at(-1)?.waiting).toEqual({
      reason: "unreachable",
      attempt: 1,
      maxAttempts: 5,
      nextAt: clock.now().getTime() + 1_000,
    });
  });

  it("stops after five retries that move nothing, and tries a machine it gave up on once per read until a stream from it moves", async () => {
    let port = await deadPort();
    const machine = await scriptedMachine(answerWindow);
    close.push(machine.close);
    const { get } = hub(() => port);

    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(history.stop);
    for (let attempt = 1; attempt <= 5; attempt++) {
      await waitFor(() => progressOf(history.events).some((p) => p.waiting?.attempt === attempt));
      expect(progressOf(history.events).at(-1)?.waiting).toMatchObject({
        reason: "unreachable",
        attempt,
        maxAttempts: 5,
      });
      clock.advance(1_000 * 2 ** (attempt - 1));
    }
    await history.finished;
    const end = history.named().at(-1)!;
    expect(end.event).toBe("error");
    expect(JSON.parse(end.data)).toMatchObject({
      code: "machine_unreachable",
      details: { machineId: MACHINE, reason: "unreachable" },
    });
    expect(progressOf(history.events).some((p) => (p.waiting?.attempt ?? 0) > 5)).toBe(false);

    // Opened again while the machine stays out of reach: one attempt, no wait, the same end.
    const again = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await again.finished;
    expect(progressOf(again.events).some((p) => p.waiting !== null)).toBe(false);
    expect(JSON.parse(again.named().at(-1)!.data)).toMatchObject({ code: "machine_unreachable" });

    // Back: the read goes through.
    port = machine.port;
    const back = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await back.finished;
    expect(back.has("done")).toBe(true);

    // Down again after a stream moved: the next read waits with every retry once more.
    await machine.close();
    await waitFor(() => sockets.fact(MACHINE)?.state === "failed");
    port = await deadPort();
    const later = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    close.push(later.stop);
    await waitFor(() => progressOf(later.events).some((p) => p.waiting?.attempt === 1));
    expect(progressOf(later.events).at(-1)?.waiting).toMatchObject({
      reason: "unreachable",
      maxAttempts: 5,
    });
  });

  it("tells the machines list when the socket to a machine comes up and when it closes, and nothing while dials keep failing", async () => {
    const told: (string | undefined)[] = [];
    const watched: MachineSockets = new MachineSockets(() => undefined, {
      announce: () => told.push(watched.fact(MACHINE)?.state),
    });
    close.push(() => watched.close());
    const at = (port: number): ProxyTarget => ({
      agent: new http.Agent(),
      port,
      cookie: "c",
      adoptedAt: null,
      session: 1,
    });
    const dead = await deadPort();
    expect("answer" in (await watched.socketFor(MACHINE, at(dead)))).toBe(true);
    expect("answer" in (await watched.socketFor(MACHINE, at(dead)))).toBe(true);
    expect(told).toEqual([]);

    const machine = await scriptedMachine(answerWindow);
    close.push(machine.close);
    expect("socket" in (await watched.socketFor(MACHINE, at(machine.port)))).toBe(true);
    expect(told).toEqual(["connected"]);
    await machine.close();
    await waitFor(() => told.length === 2);
    expect(told).toEqual(["connected", "failed"]);
  });

  it("delivers the window from the stream itself when the copy cannot be written", async () => {
    let calls = 0;
    const machine = await scriptedMachine((ws, id) => {
      calls += 1;
      answerWindow(ws, id);
    });
    close.push(machine.close);
    // A file where the copy's directory should be: nothing of the copy can open or write.
    const blocked = path.join(root, "blocked");
    await fs.writeFile(blocked, "not a directory");
    const { get } = hub(machine.port, { cache: new TraceCache(path.join(blocked, "traces")) });
    const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20&fill=1`));
    await history.finished;

    expect(
      history
        .named()
        .map((e) => e.event)
        .filter((e) => e !== "progress"),
    ).toEqual(["page", "records", "done", "filled"]);
    expect(windowRecords(history.events)).toHaveLength(2);
    expect(calls).toBe(1);
  });

  it("ends every stream of a replaced generation without an error, and any asked of it afterwards", async () => {
    const { get, sync } = hub(1, { connected: () => false });
    const waiting = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await waitFor(() => progressOf(waiting.events).some((p) => p.waiting?.attempt === 1));

    sync.close();
    await waiting.finished;
    expect(waiting.named().map((e) => e.event)).toEqual(["progress"]);

    const late = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
    await late.finished;
    expect(late.named()).toEqual([]);
  });

  it("cancels a fill another reader's window stream carries once its last fill reader leaves, its owner still there", async () => {
    // A window larger than the owner's reader takes in at once: its route is still sending it.
    const big = Array.from({ length: 300 }, (_, i) =>
      traceLine(i, `${i} ${"b".repeat(1_000)}`),
    ).join("");
    const answered: string[] = [];
    const machine = await scriptedMachine((ws, id, callPath) => {
      answered.push(callPath);
      start(ws, id);
      // A fill that never ends; the window call also gets its window first.
      event(ws, id, "window", {
        ...windowOf(big),
        totals: { ...windowOf(big).totals, fill: { bytes: 1_000_000, lines: 100 } },
      });
      if (callPath.includes("tailLimit")) {
        event(ws, id, "lines", { k: K, off: 0, ord: 0, text: big });
        event(ws, id, "ready", {});
      }
    });
    close.push(machine.close);
    const { get } = hub(machine.port);

    const filler = eventReader(await get(`/api/sessions/${SID}/history?fill=only`));
    await waitFor(() => machine.calls("/history-lines").length === 1);
    // The owner asks its window and never reads it: it stays attached, its records unsent.
    const owner = await get(`/api/sessions/${SID}/history?tailLimit=20`);
    close.push(() => owner.body?.cancel());
    await waitFor(() => machine.calls("/history-lines").length === 2);
    const [, carrying] = machine.calls("/history-lines");
    // Delivered: the hub has handled the window, its lines and `ready`.
    await waitFor(
      () => machine.frames.filter((f) => f.id === carrying && f.ack !== undefined).length >= 3,
    );
    expect(new URL(answered[1]!, "http://x").searchParams.get("fill")).toBe("1");
    expect(machine.cancelled(carrying!)).toBe(false);

    await filler.stop();
    await waitFor(() => machine.cancelled(carrying!));
  });

  it("keeps an open job's Session when the copy is over its cap, and lets one no job holds go", async () => {
    let t = 0;
    const machine = await scriptedMachine((ws, id, callPath) => {
      const sid = sessionOf(callPath);
      if (sid !== "s-open") return answerWindow(ws, id, callPath);
      const k = `default_agent/${sid}/1`;
      start(ws, id);
      event(ws, id, "window", {
        ...windowOf(FILE, k),
        totals: { ...windowOf(FILE, k).totals, fill: { bytes: 10, lines: 1 } },
      });
      event(ws, id, "lines", { k, off: 0, ord: 0, text: FILE });
      event(ws, id, "ready", {});
    });
    close.push(machine.close);
    const cache = new TraceCache(path.join(root, "copy"), {
      capBytes: Math.floor(Buffer.byteLength(FILE) * 2.5),
      clock: { now: () => new Date(++t) },
    });
    const { get } = hub(machine.port, { cache });
    const read = async (sid: string) => {
      const reader = eventReader(await get(`/api/sessions/${sid}/history?tailLimit=20`));
      await reader.finished;
    };

    // Read first, so read longest ago — but its job stays open, waiting for its fill.
    const open = eventReader(await get(`/api/sessions/s-open/history?tailLimit=20&fill=1`));
    close.push(open.stop);
    await waitFor(() => open.has("done"));
    await read("s-done");
    await read("s-last");

    // Evicted once the last stream completed, while the open job's Session is held.
    const deadline = Date.now() + 2_000;
    while ((await cache.bytes(MACHINE, "default_agent/s-done/1", 0, 1)) !== null) {
      if (Date.now() > deadline) throw new Error("the Session no job holds was never evicted");
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(await cache.bytes(MACHINE, "default_agent/s-open/1", 0, 1)).not.toBeNull();
  });
  it("deletes at its start a copy read 8 days before, by the read time it kept, and keeps one read that day", async () => {
    const copy = path.join(root, "copy");
    let now = 0;
    // What an earlier run kept: one Session read on day 0, one on day 8.
    const earlier = new TraceCache(copy, { clock: { now: () => new Date(now) } });
    const kept = async (sid: string) => {
      await earlier.reconcile(MACHINE, sid, windowOf(FILE, keyOf(sid)).files);
      await earlier.commit(MACHINE, { k: keyOf(sid), off: 0, ord: 0, text: FILE });
    };
    await kept("s-old");
    now = 8 * DAY;
    await kept("s-today");

    // The hub starts again on day 8 over the same directory; nothing is read (no machine).
    const cache = new TraceCache(copy, { clock: { now: () => new Date(now) } });
    hub(0, { cache });
    await waitFor(() => !existsSync(copyDir(copy, "s-old")));
    expect(await cache.bytes(MACHINE, keyOf("s-today"), 0, 1)).not.toBeNull();
  });

  it("deletes a copy not read for a week once a stream completes, but not an open job's read as long ago", async () => {
    const copy = path.join(root, "copy");
    let now = 0;
    const machine = await scriptedMachine((ws, id, callPath) => {
      const sid = sessionOf(callPath);
      if (sid !== "s-open") return answerWindow(ws, id, callPath);
      start(ws, id);
      event(ws, id, "window", {
        ...windowOf(FILE, keyOf(sid)),
        totals: { ...windowOf(FILE, keyOf(sid)).totals, fill: { bytes: 10, lines: 1 } },
      });
      event(ws, id, "lines", { k: keyOf(sid), off: 0, ord: 0, text: FILE });
      event(ws, id, "ready", {});
    });
    close.push(machine.close);
    const cache = new TraceCache(copy, { clock: { now: () => new Date(now) } });
    const { get } = hub(machine.port, { cache });

    // Both read on day 0; the first's job stays open, its reader waiting for the fill.
    const open = eventReader(await get(`/api/sessions/s-open/history?tailLimit=20&fill=1`));
    close.push(open.stop);
    await waitFor(() => open.has("done"));
    await readWindow(get, "s-stale");
    now = 8 * DAY;
    await readWindow(get, "s-new");

    await waitFor(() => !existsSync(copyDir(copy, "s-stale")));
    expect(await cache.bytes(MACHINE, keyOf("s-open"), 0, 1)).not.toBeNull();
    expect(await cache.bytes(MACHINE, keyOf("s-new"), 0, 1)).not.toBeNull();
  });

  it("deletes at the daily sweep a copy not read for a week, and keeps one read again 6 days before", async () => {
    const copy = path.join(root, "copy");
    let now = 0;
    const machine = await scriptedMachine((ws, id, callPath) => answerWindow(ws, id, callPath));
    close.push(machine.close);
    const cache = new TraceCache(copy, { clock: { now: () => new Date(now) } });
    const { get } = hub(machine.port, { cache });
    await readWindow(get, "s-again");
    await readWindow(get, "s-old");
    now = 2 * DAY;
    await readWindow(get, "s-again");

    // Day 8, nothing streamed since: the sweep alone finds them.
    now = 8 * DAY;
    clock.advance(CACHE_SWEEP_MS);
    await waitFor(() => !existsSync(copyDir(copy, "s-old")));
    expect(await cache.bytes(MACHINE, keyOf("s-again"), 0, 1)).not.toBeNull();
  });

  it("counts a read the copy answers alone toward the retention, across a restart", async () => {
    const copy = path.join(root, "copy");
    let now = 0;
    const machine = await scriptedMachine((ws, id, callPath) => answerWindow(ws, id, callPath));
    close.push(machine.close);
    const { get } = hub(machine.port, {
      cache: new TraceCache(copy, { clock: { now: () => new Date(now) } }),
    });
    await readWindow(get, "s-panel");
    await readWindow(get, "s-unread");

    // Day 6: the Trace panel reads one Session's events, and the copy answers them alone.
    now = 6 * DAY;
    const events = await get(`/api/sessions/s-panel/traces/1?offset=0&limit=5`);
    expect(((await events.json()) as TraceEventsResponse).events).toHaveLength(2);
    expect(machine.calls("/history-lines")).toHaveLength(2);

    // Restarted on day 10: read 4 days before, it stays; the other, read 10 days before, goes.
    now = 10 * DAY;
    const restarted = new TraceCache(copy, { clock: { now: () => new Date(now) } });
    expect(await restarted.bytes(MACHINE, keyOf("s-panel"), 0, 1)).not.toBeNull();
    expect(await restarted.bytes(MACHINE, keyOf("s-unread"), 0, 1)).toBeNull();
  });

  it("loads a Session with many subagents on every open, its `have` within what the machine takes", async () => {
    // The machine's ceiling, scaled down with the copy's budget: 150 files of held runs pass it.
    const ceiling = 20_000;
    const children = Array.from(
      { length: 150 },
      (_, i) => `session-2026-10-29-09-00-01-${String(i).padStart(8, "0")}`,
    );
    const childFile = traceLine(0, "child answer");
    const opened: string[] = [];
    const machine = await scriptedMachine((ws, id, callPath) => {
      // As the machine does: a `have` past its ceiling, or one it cannot decode, is a 400.
      const have = new URL(callPath, "http://x").searchParams.get("have");
      if (have !== null && (have.length > ceiling || decodeHistoryHave(have) === null)) {
        send(ws, {
          id,
          status: 400,
          headers: {},
          body: { error: { code: "bad_request", message: "have" } },
        });
        opened.push("refused");
        return;
      }
      opened.push("served");
      const window = windowOf(FILE);
      window.files = [
        ...window.files,
        ...children.map((child) => ({
          k: `default_agent/${child}/1`,
          ino: "21",
          birthtimeMs: 5,
          size: Buffer.byteLength(childFile),
          records: 1,
          final: true,
        })),
      ];
      start(ws, id);
      event(ws, id, "window", window);
      event(ws, id, "lines", { k: K, off: 0, ord: 0, text: FILE });
      for (const child of children) {
        event(ws, id, "lines", { k: `default_agent/${child}/1`, off: 0, ord: 0, text: childFile });
      }
      event(ws, id, "ready", {});
      event(ws, id, "done", {});
      send(ws, { id, end: true, reason: "closed" });
    });
    close.push(machine.close);
    const { get } = hub(machine.port, {
      cache: new TraceCache(path.join(root, "copy"), { haveBudgetChars: ceiling - 1_000 }),
    });
    for (let open = 0; open < 3; open++) {
      const history = eventReader(await get(`/api/sessions/${SID}/history?tailLimit=20`));
      await history.finished;
      expect(history.named().at(-1)?.event).toBe("done");
    }
    expect(opened).toEqual(["served", "served", "served"]);
  });
});
